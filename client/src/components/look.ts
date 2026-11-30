import { createContext } from 'react'

// The person's look setting, undefined for Confetti. Icons and the notes' bitmaps draw differently in Retro 95.
export const Look = createContext<string | undefined>(undefined)
