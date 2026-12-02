import type { Sql } from 'postgres'

// What describe_database tells an agent about a project's database, from
// the Postgres catalog: each table and view the connecting role can read,
// with the columns it can read and their types. A column the role has no
// SELECT on is left out and counted, so a table the role reads only in
// part says so.

const MAX_DESCRIBE_CHARS = 30_000

type ColumnRow = {
	schema: string
	name: string
	kind: string
	rows: string
	comment: string | null
	column: string
	type: string
	not_null: boolean
	column_comment: string | null
	hidden: number
}

const KINDS: Record<string, string> = {
	r: 'table',
	p: 'table',
	v: 'view',
	m: 'materialized view',
	f: 'foreign table',
}

const SHORT_TYPES: Array<[RegExp, string]> = [
	[/^timestamp with time zone$/, 'timestamptz'],
	[/^timestamp without time zone$/, 'timestamp'],
	[/^character varying/, 'varchar'],
	[/^double precision$/, 'float8'],
	[/^boolean$/, 'bool'],
]
const shortType = (type: string) =>
	SHORT_TYPES.reduce((text, [from, to]) => text.replace(from, to), type)

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

// `table` narrows the catalog to one table or view, by name or schema.name.
async function readableColumns(sql: Sql, table: string | null) {
	const dot = table?.indexOf('.') ?? -1
	const [schema, name] =
		table && dot > 0
			? [table.slice(0, dot), table.slice(dot + 1)]
			: [null, table]
	return sql<Array<ColumnRow>>`
		select n.nspname as schema, c.relname as name, c.relkind as kind,
			greatest(c.reltuples, -1)::bigint::text as rows,
			obj_description(c.oid, 'pg_class') as comment,
			a.attname as column,
			format_type(a.atttypid, a.atttypmod) as type,
			a.attnotnull as not_null,
			col_description(c.oid, a.attnum) as column_comment,
			(select count(*)::int from pg_attribute h
				where h.attrelid = c.oid and h.attnum > 0 and not h.attisdropped
				and not has_column_privilege(c.oid, h.attnum, 'SELECT')) as hidden
		from pg_class c
		join pg_namespace n on n.oid = c.relnamespace
		join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
		where c.relkind in ('r', 'p', 'v', 'm', 'f')
			and n.nspname not in ('pg_catalog', 'information_schema')
			and n.nspname not like 'pg\\_%'
			and has_schema_privilege(n.oid, 'USAGE')
			and has_column_privilege(c.oid, a.attnum, 'SELECT')
			and (${schema}::text is null or n.nspname = ${schema})
			and (${name}::text is null or c.relname = ${name})
		order by n.nspname, c.relname, a.attnum`
}

async function foreignKeys(sql: Sql, schema: string, name: string) {
	return sql<Array<{ definition: string }>>`
		select pg_get_constraintdef(k.oid) as definition
		from pg_constraint k
		join pg_class c on c.oid = k.conrelid
		join pg_namespace n on n.oid = c.relnamespace
		where k.contype = 'f' and n.nspname = ${schema} and c.relname = ${name}
		order by k.conname`
}

function groupTables(rows: Array<ColumnRow>) {
	const tables = new Map<string, Array<ColumnRow>>()
	for (const row of rows) {
		const key = `${row.schema}.${row.name}`
		tables.set(key, [...(tables.get(key) ?? []), row])
	}
	return tables
}

function heading(key: string, first: ColumnRow) {
	const rows = Number(first.rows)
	return [
		`${key} (${KINDS[first.kind] ?? 'table'}`,
		rows >= 0 && first.kind !== 'v'
			? `, about ${rows} row${rows === 1 ? '' : 's'}`
			: '',
		first.hidden ? `, ${first.hidden} more columns you cannot read` : '',
		')',
	].join('')
}

// The whole catalog the role can read, one line a table.
export async function describeDatabase(
	sql: Sql,
	table: string | null = null
): Promise<string> {
	const text = await sql.begin(async (tx) => {
		await tx`set transaction read only`
		await tx`set local statement_timeout = '8s'`
		const rows = await readableColumns(tx as unknown as Sql, table)
		const tables = groupTables(rows)
		if (!tables.size) {
			return table
				? `You can read no table or view named ${table}.`
				: 'You can read no table or view in this database.'
		}
		if (!table) {
			return [...tables]
				.map(([key, columns]) =>
					[
						`${heading(key, columns[0])}: ${columns.map((column) => `${column.column} ${shortType(column.type)}`).join(', ')}`,
						columns[0].comment ? `  ${oneLine(columns[0].comment)}` : '',
					]
						.filter(Boolean)
						.join('\n')
				)
				.join('\n')
		}
		const parts: Array<string> = []
		for (const [key, columns] of tables) {
			const first = columns[0]
			const keys = await foreignKeys(
				tx as unknown as Sql,
				first.schema,
				first.name
			)
			parts.push(
				[
					heading(key, first),
					first.comment ? oneLine(first.comment) : '',
					columns
						.map(
							(column) =>
								`- ${column.column} ${shortType(column.type)}${column.not_null ? ' not null' : ''}${column.column_comment ? `: ${oneLine(column.column_comment)}` : ''}`
						)
						.join('\n'),
					keys.length
						? `Foreign keys:\n${keys.map((key) => `- ${key.definition}`).join('\n')}`
						: '',
				]
					.filter(Boolean)
					.join('\n')
			)
		}
		return parts.join('\n\n')
	})
	return text.length > MAX_DESCRIBE_CHARS
		? `${text.slice(0, MAX_DESCRIBE_CHARS)}… (cut at ${MAX_DESCRIBE_CHARS} characters; describe one table with \`table\`)`
		: text
}
