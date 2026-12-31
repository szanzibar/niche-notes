// Every word in the README's pictures. Change anything here, then retake one scene:
//
//   npm run readme -- groceries        (or several: npm run readme -- groceries airplane)
//
// The scenes are named like the blocks below, and the pictures land in docs/images.
//
// In a task list, each line is a task:
//   Call Mom tomorrow at 6pm           words like these become the task's date
//     Buy a card                       two more spaces in make it a subtask
//   [x] Brush teeth                    it gets ticked
//   Walk the dog @Kathrin              it gets assigned, in a shared note
// Every picture is taken on Thursday, June 10, 2027, so yesterday is 2027-06-09.
//
// In a tree, each line is a note and its color, and two more spaces in put it inside the note above:
//   Recipes | Orange
// Colors: Coral Blue Green Purple Orange Pink Teal Peach Sky Lime Lilac Yellow Bubblegum Mint
//
// A phone's header has room for about 13 letters. A backtick inside a text is written \`.

export const steven = 'Steven'
export const kathrin = 'Kathrin'

// Both have the same list open. The one at the store ticks things off while the one on the couch adds more, and has an
// answer to the last of them.
export const groceries = {
  store: 'Kathrin, at the store',
  couch: 'Steven, on the couch',
  title: 'Groceries',
  tasks: `
    Milk
    Eggs
    Salad
    Cheese
  `,
  couchAdds: `
    Ice cream
    More ice cream
    Dr Pepper from Drinks of the World
  `,
  storeAnswers: ' (no)',
}

// Both start a note and share it. Steven opens Kathrin's, and they talk in it, in any order and for as long as you like.
export const together = {
  steven: 'Steven',
  kathrin: 'Kathrin',
  kathrinsNote: { title: 'Mountain trip', text: 'We leave Friday morning.' },
  stevensNote: { title: 'Mountain trip playlist', text: 'Only bangers.' },
  talk: `
    Kathrin: I pack the food.
    Steven: I pack the floppy disks.
    Kathrin: Uh huh.
  `,
  kathrinsTree: `
    Book club | Lilac
    Garden plans | Lime
  `,
  stevensTree: `
    Floppy disks | Orange
    Personal todo | Blue
  `,
}

// `types` needs a weekday and a time in it, since the date box then adds another day and changes the time.
export const dates = {
  label: 'Just type when',
  title: 'Family todo',
  tasks: `
    Water the plants every day
    Call Grandparents tomorrow at 6pm
  `,
  types: 'Trash out every monday at 7am',
  addsDay: 'Thursday',
  changesTime: '08:00',
}

// Each move is "note into note" or "note above note".
export const organize = {
  label: 'Totally flexible organization',
  tree: `
    Family todo | Coral
    Packing list | Purple
    Recipes | Orange
    Sunday pancakes | Yellow
    Mountain trip | Teal
    Weeknight ramen | Pink
    Trail ideas | Lime
  `,
  moves: `
    Sunday pancakes into Recipes
    Weeknight ramen into Recipes
    Packing list into Mountain trip
    Trail ideas into Mountain trip
    Mountain trip above Family todo
  `,
}

// Airplane mode goes on, the note gets written, its [x] tasks get ticked, and airplane mode goes off for the last line.
export const airplane = {
  label: 'Works at 35,000 feet',
  tree: `
    Groceries | Green
    Packing list | Teal
    Personal todo | Blue
    Recipes | Orange
  `,
  title: 'If we crash',
  text: 'I always think about death when I fly 🤔 🛫 🛬 ⛰️.',
  tasks: `
    Kathrin gets the house (because it's hers)
    The kids get the floppy disks
    The bank gets my debt
    My Bitwarden password is password123
    [x] Order wine
  `,
  landed: 'We landed. Never mind.',
}

// One vine and one tall plant grow, and the [x] tasks get ticked on the way. The other kinds are for people to discover.
export const plants = {
  vine: { title: 'Family todo', tasks: `
    [x] Return library books
    [x] Book appointment
    Take out recycling
  ` },
  tall: { title: 'Personal todo', tasks: `
    [x] Call insurance
    [x] Fix leaky toilets
    Water the christmas tree
  ` },
}

// One long note, in Markdown. The photo of floppy disks goes between `intro` and `text`, and the link comes last.
export const guide = {
  tree: `
    Floppy disks | Teal
    Groceries | Green
    Family todo | Coral
    Personal todo | Blue
    Recipes | Yellow
    Garden plans | Lime
    Mountain trip | Sky
    Weeknight ramen | Pink
  `,
  inside: 'Floppy disks',
  title: 'A field guide',
  intro: `
    People ask why I keep a *completely normal amount* of floppy disks in a drawer. ==No floppy disk has ever asked me to subscribe to anything.==
  `,
  text: `
    ## Know your disks

    | Size | Year | Holds | Vibe |
    | --- | --- | --- | --- |
    | 8-inch | 1971 | 80 KB | Cafeteria tray |
    | 5.25-inch | 1976 | 360 KB | Actually floppy |
    | 3.5-inch | 1987 | 1.44 MB | The save icon |

    > Never underestimate a shoebox of disks carried briskly down a hallway.

    ## Care

    - Keep away from magnets, radiators and toddlers
    - Label clearly: \`TAX_94_FINAL_v2\`, never \`stuff\`
  `,
  link: { address: 'https://floppy.example/', title: 'Society for the Appreciation of the Save Icon' },
}

// The desktop pictures share these notes: `family` in Organic, `personal` beside Due and in Confetti, `evening` in the
// dark and `retro` in Retro 95. Due gathers the dates from all of them.
export const desk = {
  family: { title: 'Family todo', tasks: `
    Return library books 2027-06-09 @Steven
    Book appointment @Kathrin
    Take out recycling every friday @Kathrin
    stay aligned @Steven
    Plan Date sunday
      [x] Pick a restaurant
      [x] Check with Kathrin
      Book table for 2
  ` },
  groceries: { title: 'Groceries', tasks: `
    Milk
    Eggs
    Ice cream
  ` },
  personal: { title: 'Personal todo', tasks: `
    Water the christmas tree every day
    Call insurance today at 2pm
    scroll reels in a stupefied daze for at least 4 hours
    let me out
    Fix leaky toilets tomorrow
    I want to be free
  ` },
  evening: { title: 'Evening routine', tasks: `
    [x] Load dishwasher
    [x] Brush teeth
    Lock back door
    Stare into the void
    Set alarm tomorrow at 7am
  ` },
  retro: { title: 'Floppy disks', text: `
    ## Priorities

    - [ ] sort floppy disks
    - [ ] count floppy disks
    - [ ] Whatever else a normal person does with their normal amount of floppy disks

    ## Inventory

    | Label | Size | Notes |
    | --- | --- | --- |
    | Tax 1994 | 1.44 MB | DO NOT ERASE |
    | DOOM II (4/5) | 1.44 MB | Essential |
  ` },
  tree: `
    Recipes | Orange
      Sunday pancakes | Yellow
      Weeknight ramen | Pink
  `,
  // A note of Kathrin's in Steven's tree.
  shared: 'Mountain trip',
}
