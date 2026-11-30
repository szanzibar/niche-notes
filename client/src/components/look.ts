import { createContext } from 'react'

// The person's look setting, undefined for Confetti. Icons draw differently in Retro 95 and Organic, and the notes' bitmaps in Retro 95.
export const Look = createContext<string | undefined>(undefined)
