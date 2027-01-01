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
// A phone's header has room for about 13 letters. \n in a label starts a new line. A backtick inside a text is written \`.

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

// Kathrin writes a note and shares it. Then Steven opens it and adds a line.
export const together = {
  steven: 'Steven',
  kathrin: 'Kathrin',
  title: 'Mountain trip',
  kathrinWrites: `
    We leave Friday morning.
    I pack the food.
  `,
  stevenAdds: 'I pack the espresso machine and grinder.',
  kathrinsTree: `
    Book club | Lilac
    Garden plans | Lime
  `,
  stevensTree: `
    Coffee | Orange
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

// Airplane mode goes on, the note gets written, and airplane mode goes off for the last line.
export const airplane = {
  label: 'Works offline.\nJournal at 35,000 feet',
  tree: `
    Groceries | Green
    Packing list | Teal
    Personal todo | Blue
    Recipes | Orange
  `,
  title: 'Journal entry',
  text: `
    Thoughts about dying in a plane crash
    That was a really bumpy takeoff
    I always think about death when I fly 🤔 🛫 🛬 ⛰️.
  `,
  landed: 'We landed. Never mind.',
}

// Every task gets ticked, and each one grows the plant a step. About 20 fit on the phone.
export const plants = {
  title: 'Groceries',
  tasks: `
    Milk
    Eggs
    Salad
    Cheese
    Butter
    Yogurt
    Bread
    Bananas
    Apples
    Lemons
    Carrots
    Onions
    Garlic
    Potatoes
    Tomatoes
    Rice
    Pasta
    Coffee beans
    Ice cream
    Dr Pepper
  `,
}

// One note from the tree, in Markdown. The photo, readme-photo.png in this folder, goes above `text`, and the link comes last.
export const guide = {
  title: 'Mountain trip',
  tree: `
    Mountain trip | Orange
      Packing list | Purple
      Trail ideas | Lime
    Groceries | Green
    Family todo | Coral
    Personal todo | Blue
    Recipes | Yellow
      Sunday pancakes | Peach
      Weeknight ramen | Pink
  `,
  text: `
    We leave ==Friday morning==.

    ## Who packs what

    | What | Who |
    | --- | --- |
    | Food | Kathrin |
    | Espresso machine and grinder | Steven |

    ## Trails

    - Up to the lake, about 2 hours
    - Along the ridge, most of a day
    - The short one, if it rains
  `,
  link: { address: 'https://trails.example/', title: 'Trail map' },
}

// The desktop pictures share these notes: `family` in Organic, `personal` beside Due and in Confetti, `evening` in the
// dark and `retro` in Retro 95. Due gathers the dates from all of them.
export const desk = {
  family: { title: 'Family todo', tasks: `
    Return library books 2027-06-09 @Steven
    Book appointment @Kathrin
    Take out recycling every friday @Kathrin
    stay aligned @Steven
    Plan date sunday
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

// The card people see when someone sends them the link, with the two phones from `groceries` beside these words.
export const card = {
  title: 'Niche Notes',
  text: 'Todo lists, shopping lists and notes about anything.',
}
