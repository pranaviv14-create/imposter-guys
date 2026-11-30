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
/**
 * More words (each with its imposter hint), added to the bank above so games stay varied.
 * Format: category -> { word: hint }.
 */
const MORE_WORDS: Record<string, Record<string, string>> = {
  Food: { Biryani: 'Rice', Samosa: 'Triangle', Taco: 'Shell', Ramen: 'Broth', Omelette: 'Eggs', Cupcake: 'Frosting', Pretzel: 'Twist', 'French Fries': 'Salty', Sandwich: 'Bread', Dosa: 'Crispy', 'Pani Puri': 'Tangy', Cheesecake: 'Creamy', Noodles: 'Slurp', Idli: 'Fluffy', Kebab: 'Skewer' },
  Fruits: { Banana: 'Peel', Mango: 'Summer', Pineapple: 'Spiky', Watermelon: 'Seeds', Strawberry: 'Red', Coconut: 'Hairy', Grapes: 'Bunch', Orange: 'Juice', Apple: 'Teacher', Cherry: 'Stone', Kiwi: 'Fuzzy', Lemon: 'Sour', Papaya: 'Orange', Pomegranate: 'Jewels', Avocado: 'Toast', Blueberry: 'Muffin', Peach: 'Soft', Lychee: 'Sweet', Guava: 'Green', 'Dragon Fruit': 'Pink' },
  Drinks: { Coffee: 'Morning', Milkshake: 'Straw', Lemonade: 'Stand', 'Hot Chocolate': 'Winter', Smoothie: 'Blender', 'Orange Juice': 'Breakfast', 'Green Tea': 'Leaves', 'Coconut Water': 'Fresh', Soda: 'Fizz', 'Bubble Tea': 'Pearls', 'Masala Chai': 'Spice', 'Iced Tea': 'Cold' },
  Animals: { Tiger: 'Stripes', Panda: 'Bamboo', Zebra: 'Lines', Owl: 'Night', Camel: 'Hump', Crocodile: 'Teeth', Butterfly: 'Wings', Squirrel: 'Nuts', Jellyfish: 'Sting', Gorilla: 'Strong', Bat: 'Upside', Turtle: 'Shell', Wolf: 'Howl', Hippo: 'River' },
  Pets: { Puppy: 'Wag', Kitten: 'Purr', Goldfish: 'Bowl', Hamster: 'Wheel', Rabbit: 'Carrot', 'Guinea Pig': 'Squeak', Budgie: 'Cage', Tortoise: 'Slow', Pony: 'Ride', Ferret: 'Sneaky' },
  Places: { Zoo: 'Cages', Cinema: 'Screen', Bakery: 'Oven', Temple: 'Prayer', 'Train Station': 'Platform', Waterpark: 'Slides', Farm: 'Barn', 'Haunted House': 'Scary', Mall: 'Shops', School: 'Class', Gym: 'Sweat', Hotel: 'Room', Playground: 'Swings', Market: 'Stalls' },
  Countries: { India: 'Spices', Japan: 'Anime', Brazil: 'Carnival', Egypt: 'Sand', France: 'Fashion', Italy: 'Pasta', Australia: 'Outback', Canada: 'Maple', Mexico: 'Sombrero', China: 'Wall', Kenya: 'Safari', Greece: 'Islands', Thailand: 'Temples', Iceland: 'Cold', Switzerland: 'Cheese', Spain: 'Flamenco' },
  Landmarks: { 'Eiffel Tower': 'Paris', 'Taj Mahal': 'Marble', Pyramids: 'Ancient', 'Great Wall': 'Long', 'Statue of Liberty': 'Torch', 'Big Ben': 'Bells', 'Mount Everest': 'Peak', 'Niagara Falls': 'Mist', Colosseum: 'Arena', 'Golden Gate Bridge': 'Red', Stonehenge: 'Circle', 'Sydney Opera House': 'Sails' },
  Things: { Mirror: 'Reflection', Pillow: 'Soft', Ladder: 'Climb', Scissors: 'Cut', Wallet: 'Money', Clock: 'Tick', Kite: 'Wind', Magnet: 'Stick', Flashlight: 'Dark', Teapot: 'Pour', Suitcase: 'Travel', Bicycle: 'Pedal', 'Rubber Duck': 'Bath', Headphones: 'Ears' },
  Tech: { Smartphone: 'Screen', Laptop: 'Keys', Robot: 'Metal', Drone: 'Fly', 'Video Game': 'Controller', Selfie: 'Pose', 'Wi-Fi': 'Signal', Emoji: 'Smiley', Smartwatch: 'Wrist', Printer: 'Paper', Charger: 'Battery', Keyboard: 'Typing', 'Virtual Reality': 'Goggles', Password: 'Secret', Podcast: 'Listen', Calculator: 'Maths' },
  Clothes: { Hoodie: 'Warm', Sneakers: 'Laces', Pajamas: 'Bedtime', Raincoat: 'Wet', Tie: 'Office', Scarf: 'Neck', Saree: 'Drape', Sunhat: 'Shade', Socks: 'Feet', Jeans: 'Denim', Swimsuit: 'Pool', Gloves: 'Hands', Tuxedo: 'Fancy', 'Flip Flops': 'Slap' },
  Activities: { Painting: 'Brush', Dancing: 'Moves', Hiking: 'Trail', Shopping: 'Bags', Swimming: 'Pool', Cooking: 'Kitchen', Sleeping: 'Snore', Texting: 'Thumbs', Reading: 'Pages', Drawing: 'Pencil' },
  Sports: { Cricket: 'Bat', Football: 'Goal', Basketball: 'Hoop', Tennis: 'Racket', Badminton: 'Shuttle', Chess: 'Checkmate', Boxing: 'Gloves', Golf: 'Hole', Volleyball: 'Net', 'Table Tennis': 'Paddle', Kabaddi: 'Breath', Archery: 'Arrow', Wrestling: 'Mat', Marathon: 'Miles', Hockey: 'Stick', Gymnastics: 'Flip' },
  Jobs: { Doctor: 'Patient', Teacher: 'Lesson', 'Police Officer': 'Badge', Photographer: 'Camera', Scientist: 'Lab', YouTuber: 'Subscribe', Pirate: 'Ship', Mechanic: 'Wrench', Waiter: 'Menu', Nurse: 'Care', Builder: 'Bricks' },
  Nature: { Sunset: 'Evening', Cave: 'Echo', Island: 'Palm', Earthquake: 'Shake', Moon: 'Night', Cactus: 'Prickly', Mushroom: 'Forest', Snowflake: 'Unique', River: 'Flow', Mountain: 'Climb' },
  'Party Time': { Wedding: 'Ring', Diwali: 'Lights', Halloween: 'Costume', 'New Year': 'Countdown', 'Christmas Tree': 'Ornaments', Holi: 'Colours', Graduation: 'Cap', Karaoke: 'Sing' },
  Vehicles: { Helicopter: 'Blades', Submarine: 'Underwater', Tractor: 'Field', Ambulance: 'Siren', Rocket: 'Launch', 'Hot Air Balloon': 'Basket', Scooter: 'Two wheels', 'Auto Rickshaw': 'Three wheels', 'Fire Truck': 'Hose', Yacht: 'Rich', Bulldozer: 'Push', Train: 'Tracks', Taxi: 'Yellow', Motorbike: 'Helmet', Spaceship: 'Stars', 'Cable Car': 'Wire' },
  'At Home': { Kitchen: 'Stove', Bathtub: 'Bubbles', Fridge: 'Cold', Sofa: 'Relax', Garden: 'Plants', Staircase: 'Steps', Doorbell: 'Ding', 'Washing Machine': 'Spin', 'Bunk Bed': 'Ladder', Balcony: 'Outside', Fireplace: 'Warm', 'Ceiling Fan': 'Breeze', Bookshelf: 'Novels', Garage: 'Car', Attic: 'Dusty', 'Alarm Clock': 'Wake' },
  School: { Homework: 'Evening', Exam: 'Stress', Blackboard: 'Chalk', Lunchbox: 'Tiffin', 'School Bus': 'Ride', Pencil: 'Sharpen', Recess: 'Break', 'Report Card': 'Grades', Principal: 'Office', 'Science Lab': 'Test tube', 'Field Trip': 'Outing', Uniform: 'Same', Eraser: 'Mistake', Globe: 'World', Notebook: 'Lines', 'Spelling Bee': 'Letters' },
  Body: { Eyebrow: 'Raise', Elbow: 'Bend', Knee: 'Joint', Tongue: 'Taste', 'Belly Button': 'Middle', Fingerprint: 'Unique', Heart: 'Beat', Teeth: 'Brush', Hair: 'Comb', Nose: 'Smell', Thumb: 'Like', Skeleton: 'Bones' },
  Music: { Guitar: 'Strings', Drums: 'Beat', Violin: 'Bow', Trumpet: 'Brass', Microphone: 'Voice', Concert: 'Stage', Flute: 'Blow', Harmonica: 'Pocket', Rap: 'Rhymes', Lullaby: 'Baby', Orchestra: 'Conductor', Tabla: 'Hands', Saxophone: 'Jazz', Choir: 'Group' },
  Fantasy: { Dragon: 'Fire', Unicorn: 'Horn', Mermaid: 'Tail', Wizard: 'Wand', Vampire: 'Fangs', Zombie: 'Brains', Ghost: 'Boo', Fairy: 'Dust', Alien: 'Green', Superhero: 'Cape', 'Time Machine': 'Past', Genie: 'Lamp', Werewolf: 'Full moon', Invisibility: 'Unseen' },
  Feelings: { Jealousy: 'Green', Excitement: 'Jump', Boredom: 'Yawn', Embarrassment: 'Blush', Homesick: 'Miss', Surprise: 'Gasp', Nervous: 'Sweat', Hungry: 'Stomach', Proud: 'Chest', Grumpy: 'Frown' },
  Weather: { Snowstorm: 'White', Heatwave: 'Sweat', Drizzle: 'Light', Fog: 'Grey', Hailstorm: 'Ice', Monsoon: 'Season', Breeze: 'Gentle', Lightning: 'Flash', Hurricane: 'Spin', Sunshine: 'Bright' },
  Space: { 'Black Hole': 'Pull', Planet: 'Orbit', Satellite: 'Signal', Comet: 'Tail', Galaxy: 'Spiral', Mars: 'Red', 'Shooting Star': 'Wish', 'Moon Landing': 'Footprint', 'Saturn Rings': 'Circle', UFO: 'Saucer', Astronaut: 'Float' },
};
for (const [category, entries] of Object.entries(MORE_WORDS)) {
  const list = (WORD_BANK[category] ??= []);
  for (const [word, hint] of Object.entries(entries)) {
    if (!(word in WORD_HINTS)) { list.push(word); WORD_HINTS[word] = hint; }
  }
}
/** Total number of different words. */
export const WORD_COUNT = Object.values(WORD_BANK).reduce((n, l) => n + l.length, 0);
export const hintFor = (word: string) => WORD_HINTS[word] ?? '';

/**
 * Picks a fresh secret word: no word repeats until the whole list has been used, a category is
 * chosen first (so big categories don't dominate), and never the same category as last game.
 */
export function pickWord(used: Set<string>, rand: () => number = Math.random, avoidCategory = ''): { category: string; word: string } {
  const all: { category: string; word: string }[] = [];
  for (const [category, words] of Object.entries(WORD_BANK)) for (const word of words) all.push({ category, word });
  let pool = all.filter((w) => !used.has(w.word));
  if (!pool.length) { used.clear(); pool = all; }
  const cats = [...new Set(pool.map((w) => w.category))];
  const okCats = cats.length > 1 ? cats.filter((c) => c !== avoidCategory) : cats;
  const category = okCats[Math.floor(rand() * okCats.length)];
  const inCat = pool.filter((w) => w.category === category);
  const pick = inCat[Math.floor(rand() * inCat.length)];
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
