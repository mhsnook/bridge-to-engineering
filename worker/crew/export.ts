import type { Sql } from './paintings'

type Row = Record<string, string | number | null>

// Everything the admin wrote or the crew kept, without messages, runs or
// pictures: a copy to read through before the room starts again.
export function keepsakes(sql: Sql, at: string) {
	return {
		exported_at: at,
		character: sql<Row>`select * from character order by agent`,
		memory: sql<Row>`select * from memory order by agent, id`,
		todo: sql<Row>`select * from todo order by agent, id`,
		open_item: sql<Row>`select * from open_item order by agent, id`,
		common_knowledge: sql<Row>`select * from common_knowledge order by id`,
		charter: sql<Row>`select * from charter order by room, id`,
		project: sql<Row>`select * from project order by created_at`,
		painter_style: sql<Row>`select * from painter_style order by id`,
		document: sql<Row>`
			select d.id, d.room, d.name, d.revision, r.text, r.by, r.by_name, r.at
			from document d
			left join document_revision r
				on r.document = d.id and r.revision = d.revision
			order by d.room, d.name`,
	}
}
