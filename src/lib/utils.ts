import { type ClassValue, clsx } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

// `text-body` and `text-meta` are font sizes from globals.css. Unregistered,
// tailwind-merge takes them for colours and drops a `text-<colour>` beside
// them.
const twMerge = extendTailwindMerge({
	extend: { classGroups: { 'font-size': [{ text: ['body', 'meta'] }] } },
})

export function cn(...inputs: ClassValue[]) {
	return twMerge(clsx(inputs))
}
