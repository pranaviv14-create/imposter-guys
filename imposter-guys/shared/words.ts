export const WORD_BANK: Record<string, string[]> = {
  Food: ['Pizza', 'Sushi', 'Pancakes', 'Popcorn', 'Burrito', 'Ice Cream', 'Spaghetti', 'Donut', 'Hot Dog', 'Chocolate', 'Waffle', 'Cheeseburger', 'Dumplings', 'Lasagna', 'Croissant', 'Nachos'],
  Animals: ['Penguin', 'Giraffe', 'Octopus', 'Kangaroo', 'Flamingo', 'Hedgehog', 'Dolphin', 'Sloth', 'Peacock', 'Chameleon', 'Raccoon', 'Elephant', 'Koala', 'Shark', 'Parrot', 'Llama'],
  Places: ['Beach', 'Airport', 'Library', 'Casino', 'Hospital', 'Museum', 'Volcano', 'Lighthouse', 'Aquarium', 'Castle', 'Circus', 'Supermarket', 'Desert', 'Stadium', 'Campsite', 'Space Station'],
  Things: ['Umbrella', 'Skateboard', 'Telescope', 'Toothbrush', 'Backpack', 'Trampoline', 'Microwave', 'Sunglasses', 'Piano', 'Balloon', 'Candle', 'Hammock', 'Lawnmower', 'Snow Globe', 'Passport', 'Remote Control'],
  Activities: ['Surfing', 'Karaoke', 'Camping', 'Bowling', 'Yoga', 'Fishing', 'Skydiving', 'Gardening', 'Juggling', 'Skiing', 'Baking', 'Knitting', 'Paintball', 'Snorkeling', 'Moonwalking', 'Limbo'],
  Jobs: ['Astronaut', 'Chef', 'Firefighter', 'Magician', 'Dentist', 'Pilot', 'Lifeguard', 'Detective', 'Farmer', 'Plumber', 'DJ', 'Zookeeper', 'Barista', 'Clown', 'Librarian', 'Referee'],
  Nature: ['Rainbow', 'Tornado', 'Waterfall', 'Glacier', 'Thunderstorm', 'Coral Reef', 'Quicksand', 'Avalanche', 'Geyser', 'Eclipse', 'Jungle', 'Meteor', 'Swamp', 'Iceberg', 'Northern Lights', 'Tide Pool'],
  'Party Time': ['Piñata', 'Confetti', 'Limousine', 'Fireworks', 'Disco Ball', 'Birthday Cake', 'Photo Booth', 'Bouncy Castle', 'Treasure Hunt', 'Pillow Fight', 'Conga Line', 'Magic Trick', 'Sleepover', 'Roller Coaster', 'Ferris Wheel', 'Water Balloon'],
};

/** A loose clue for each word, given to the imposter when the host turns hints all the way up. */
export const WORD_HINTS: Record<string, string> = {
  "Pizza": "Slice",
  "Sushi": "Rice",
  "Pancakes": "Syrup",
  "Popcorn": "Movie",
  "Burrito": "Wrap",
  "Ice Cream": "Cone",
  "Spaghetti": "Fork",
  "Donut": "Ring",
  "Hot Dog": "Bun",
  "Chocolate": "Sweet",
  "Waffle": "Grid",
  "Cheeseburger": "Grill",
  "Dumplings": "Steam",
  "Lasagna": "Layers",
  "Croissant": "Butter",
  "Nachos": "Crunch",
  "Penguin": "Ice",
  "Giraffe": "Tall",
  "Octopus": "Ink",
  "Kangaroo": "Jump",
  "Flamingo": "Pink",
  "Hedgehog": "Spiky",
  "Dolphin": "Smart",
  "Sloth": "Slow",
  "Peacock": "Feathers",
  "Chameleon": "Colours",
  "Raccoon": "Mask",
  "Elephant": "Trunk",
  "Koala": "Tree",
  "Shark": "Fin",
  "Parrot": "Talk",
  "Llama": "Wool",
  "Beach": "Sand",
  "Airport": "Gate",
  "Library": "Quiet",
  "Casino": "Luck",
  "Hospital": "Doctor",
  "Museum": "History",
  "Volcano": "Hot",
  "Lighthouse": "Coast",
  "Aquarium": "Glass",
  "Castle": "King",
  "Circus": "Tent",
  "Supermarket": "Trolley",
  "Desert": "Dry",
  "Stadium": "Crowd",
  "Campsite": "Fire",
  "Space Station": "Orbit",
  "Umbrella": "Rain",
  "Skateboard": "Wheels",
  "Telescope": "Stars",
  "Toothbrush": "Morning",
  "Backpack": "School",
  "Trampoline": "Bounce",
  "Microwave": "Beep",
  "Sunglasses": "Bright",
  "Piano": "Keys",
  "Balloon": "Float",
  "Candle": "Wax",
  "Hammock": "Swing",
  "Lawnmower": "Grass",
  "Snow Globe": "Shake",
  "Passport": "Travel",
  "Remote Control": "Sofa",
  "Surfing": "Waves",
  "Karaoke": "Sing",
  "Camping": "Outdoors",
  "Bowling": "Pins",
  "Yoga": "Stretch",
  "Fishing": "Patience",
  "Skydiving": "Plane",
  "Gardening": "Soil",
  "Juggling": "Balls",
  "Skiing": "Snow",
  "Baking": "Oven",
  "Knitting": "Needles",
  "Paintball": "Splat",
  "Snorkeling": "Mask",
  "Moonwalking": "Backwards",
  "Limbo": "Low",
  "Astronaut": "Rocket",
  "Chef": "Kitchen",
  "Firefighter": "Hose",
  "Magician": "Hat",
  "Dentist": "Teeth",
  "Pilot": "Sky",
  "Lifeguard": "Pool",
  "Detective": "Clues",
  "Farmer": "Tractor",
  "Plumber": "Pipes",
  "DJ": "Music",
  "Zookeeper": "Cages",
  "Barista": "Coffee",
  "Clown": "Nose",
  "Librarian": "Books",
  "Referee": "Whistle",
  "Rainbow": "Colours",
  "Tornado": "Spin",
  "Waterfall": "Drop",
  "Glacier": "Slow",
  "Thunderstorm": "Loud",
  "Coral Reef": "Fish",
  "Quicksand": "Sink",
  "Avalanche": "Mountain",
  "Geyser": "Burst",
  "Eclipse": "Shadow",
  "Jungle": "Vines",
  "Meteor": "Falling",
  "Swamp": "Mud",
  "Iceberg": "Titanic",
  "Northern Lights": "Glow",
  "Tide Pool": "Rocks",
  "Piñata": "Stick",
  "Confetti": "Paper",
  "Limousine": "Long",
  "Fireworks": "Bang",
  "Disco Ball": "Sparkle",
  "Birthday Cake": "Wish",
  "Photo Booth": "Smile",
  "Bouncy Castle": "Air",
  "Treasure Hunt": "Map",
  "Pillow Fight": "Feathers",
  "Conga Line": "Dance",
  "Magic Trick": "Card",
  "Sleepover": "Pyjamas",
  "Roller Coaster": "Scream",
  "Ferris Wheel": "View",
  "Water Balloon": "Splash",
};
export const hintFor = (word: string) => WORD_HINTS[word] ?? '';

export function pickWord(used: Set<string>, rand: () => number = Math.random): { category: string; word: string } {
  const all: { category: string; word: string }[] = [];
  for (const [category, words] of Object.entries(WORD_BANK)) for (const word of words) all.push({ category, word });
  let pool = all.filter((w) => !used.has(w.word));
  if (!pool.length) { used.clear(); pool = all; }
  const pick = pool[Math.floor(rand() * pool.length)];
  used.add(pick.word);
  return pick;
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
/** A clue may not simply contain the secret word. */
export function clueGivesAwayWord(clue: string, word: string): boolean {
  const c = norm(clue);
  const w = norm(word);
  return c.length > 0 && w.length > 0 && c.includes(w);
}

export function cleanText(s: unknown, max: number): string {
  return String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

export function shuffle<T>(arr: T[], rand: () => number = Math.random): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
