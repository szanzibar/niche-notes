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
// A phone's header has room for about 11 letters, or 9 in `together`, where it also shows whose note it is. A backtick inside a text is written \`.

export const steven = 'Steven'
export const kathrin = 'Kathrin'

// Both have the same list open. Steven ticks all but the last task and adds one after it, while Kathrin adds hers.
// Then Kathrin has something to say about Steven's.
export const groceries = {
  steven: 'Steven, at the store',
  kathrin: 'Kathrin, on the couch',
  title: 'Groceries',
  tasks: `
    Milk
    Eggs
    Bananas
    Coffee
  `,
  kathrinAdds: `
    Ice cream
    More ice cream
  `,
  stevenAdds: 'Floppy disks',
  kathrinReplies: ' (no)',
}

// Both start a note and share it. Steven opens Kathrin's, and they talk in it, in any order and for as long as you like.
export const together = {
  steven: 'Steven',
  kathrin: 'Kathrin',
  kathrinsNote: { title: 'Cabin trip', text: 'We leave Friday after work.' },
  stevensNote: { title: 'Songs', text: 'Only bangers.' },
  talk: `
    Kathrin: I pack the food.
    Steven: I pack the floppy disks.
    Kathrin: Absolutely not.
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

// `types` needs a weekday and a time in it, since the date box then adds a day and changes the time.
export const dates = {
  label: 'Just type when',
  title: 'Family todo',
  tasks: `
    Water the plants every day
    Call Mom tomorrow at 6pm
  `,
  types: 'Trash out every thursday at 7pm',
  addsDay: 'Monday',
  changesTime: '20:30',
}

// Each move is "note into note" or "note above note".
export const organize = {
  label: 'Tidy up with a finger',
  tree: `
    Family todo | Coral
    Packing list | Purple
    Recipes | Orange
    Sunday pancakes | Yellow
    Cabin trip | Teal
    Weeknight ramen | Pink
    Trail ideas | Lime
  `,
  moves: `
    Sunday pancakes into Recipes
    Weeknight ramen into Recipes
    Packing list into Cabin trip
    Trail ideas into Cabin trip
    Cabin trip above Family todo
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
  text: 'That was a weird noise.',
  tasks: `
    Kathrin gets the house
    The kids get the floppy disks
    Nobody opens my browser history
    [x] Finish these pretzels
  `,
  landed: 'We landed. Never mind.',
}

// The [x] tasks get ticked as the plants grow. Three tasks fit.
export const vines = {
  pea: { label: 'Sweet pea', title: 'Family todo', tasks: `
    [x] Return library books
    [x] Book the vet
    Call Mom
  ` },
  glory: { label: 'Morning glory', title: 'Personal todo', tasks: `
    [x] Dentist
    [x] Haircut
    Be normal
  ` },
  pumpkin: { label: 'Pumpkin', title: 'Evening routine', tasks: `
    [x] Load dishwasher
    [x] Brush teeth
    Stare into the void
  ` },
}
export const trees = {
  redwood: { label: 'Redwood', title: 'Garden', tasks: `
    [x] Prune the roses
    [x] Plant garlic
    Talk to the tomatoes
  ` },
  bamboo: { label: 'Bamboo', title: 'House', tasks: `
    [x] Fix loose hinge
    [x] Find the noise
    Befriend the noise
  ` },
  hollyhock: { label: 'Hollyhock', title: 'Party', tasks: `
    [x] Bake a cake
    [x] Hide the presents
    Act surprised
  ` },
}

export const bugs = {
  day: { label: 'Bees by day', title: 'Party', tasks: `
    Bake a cake
    Hide the presents
    Act surprised
  ` },
  night: { label: 'Fireflies by night', title: 'Bedtime', tasks: `
    Brush teeth
    Lock back door
    Stare into the void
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
    Cabin trip | Sky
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
    Book vet appointment @Kathrin
    Take out recycling every friday @Steven
    stay aligned @Kathrin
    Plan Mom’s birthday dinner sunday
      [x] Pick a restaurant
      [x] Check with Kathrin
      Book table for 6
  ` },
  groceries: { title: 'Groceries', tasks: `
    Milk
    Eggs
    Bananas
  ` },
  personal: { title: 'Personal todo', tasks: `
    Water the balcony herbs every day
    Call dentist today at 2pm
    scroll reels in a stupefied daze for at least 4 hours
    let me out
    Fix loose cabinet hinge tomorrow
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
    - [ ] play with floppy disks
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
  shared: 'Cabin trip',
}
