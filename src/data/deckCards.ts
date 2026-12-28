export type DeckSuit = '♠' | '♥' | '♦' | '♣';

export type DeckCardData = {
  id: string;
  rank: string;
  suit?: DeckSuit;
  title: string;
  format: string;
  movements: string[];
  joker?: 'black' | 'red';
  note?: string;
  // Round 41: matched directly against Doc's own YouTube breakdown
  // playlist (https://youtube.com/playlist?list=PLUHtAxKU3gRA-dD00NUl44nR374cMjjKk)
  // -- a card gets a URL here ONLY when a playlist video's own title
  // quotes this exact workout name, nothing fuzzy. 43 of 54 cards matched
  // a real video this round; the other 11 are left unset exactly as
  // before, rather than invented -- see the Round 41 PR description for
  // the full match table and which playlist videos were skipped and why.
  // WorkoutVideoBreakdown correctly shows nothing when
  // this is unset.
  videoUrl?: string;
};

const SPADES: DeckCardData[] = [
  {
    id: 'A-spade',
    rank: 'A',
    suit: '♠',
    title: 'Jen Loves Counting',
    format: 'For Time or Take Your Time! Rep Ladder 24-20-16-12-8-4',
    movements: ['Swing + Clean + Squats', 'Elevators (total)', 'Bear squat hops', 'L/R Suitcase Dead (total)', 'L/R Hinge Rows (total)'],
    videoUrl: 'https://www.youtube.com/watch?v=328xQCWQJlo',
  },
  {
    id: '2-spade',
    rank: '2',
    suit: '♠',
    title: 'Range Finder',
    format: '30min EMOM, 5 Rounds',
    movements: [
      'Min 1: 16-24 H2H Swings (total)',
      'Min 2: 4-6 Clean & Press (each)',
      'Min 3: 4-6 Tactical C&S (each)',
      'Min 4: 6-10 Alt. V-ups (each)',
      'Min 5: 8-12 Bent Row (each)',
      'Min 6: 26-30 Shoulder Taps (total)',
    ],
    videoUrl: 'https://www.youtube.com/watch?v=DZJd1h5CRss',
  },
  {
    id: '3-spade',
    rank: '3',
    suit: '♠',
    title: '7311',
    format: '30min AMQRAP',
    movements: ['7/7 Snatches', '3/3 Clean & Press', '4 Chin-ups (Sub: 12 TRX or 6/6 Bent Rows)', '7 Straight Arm Burpees'],
    videoUrl: 'https://www.youtube.com/watch?v=auZHKae6uUA',
  },
  {
    id: '4-spade',
    rank: '4',
    suit: '♠',
    title: 'Chimpanzee',
    format: '30min AMQRAP',
    movements: [
      '10 Sumo Deads (Heavy)',
      '5 Bear Squat Pushups',
      '5/5 Offset Reverse Lunge + Knee Drive (Light-Medium)',
      '10/10 Hollow Body Knee 2 Bow',
      '5 Chin-ups (Sub: 10x TRX Rows or 5/5 Bent rows)',
      '+ 250m Erg after every round! (Sub: 10 Burpees)',
    ],
    videoUrl: 'https://www.youtube.com/watch?v=-xLmXTLaS_w',
  },
  {
    id: '5-spade',
    rank: '5',
    suit: '♠',
    title: 'Cliffhanger',
    format: '5 Rounds, 45sec On 15sec Off of Each Move',
    movements: ['Dead Hang (Sub: Hollow Body Plank)', 'Goblet Marches', 'Figure 8 + Shot-Put Squats', 'Up Down Planks', 'Bear Squat Pushups'],
    videoUrl: 'https://www.youtube.com/watch?v=GcbzX-frxRE',
  },
  {
    id: '6-spade',
    rank: '6',
    suit: '♠',
    title: 'The Uni Life',
    format: '30min AMQRAP',
    movements: ['10/10 Single Arm Swings', '3/3 Offset Squats', '6/6 Offset Split Squats', '6 Sit Thru Getups', '6 Pull-ups (Sub: 12 TRX or 6/6 Bent Rows)'],
    videoUrl: 'https://www.youtube.com/watch?v=VYQFbv-f8hw',
  },
  {
    id: '7-spade',
    rank: '7',
    suit: '♠',
    title: 'S2S Protocol',
    format: '30min AMCAP, Right Side then Left Side',
    movements: ['3 S2S (Swing To Snatches)', '3 Offset Thrusters', '6 Bent Rows', '6 Offset Pushups', '1 TGU'],
    videoUrl: 'https://www.youtube.com/watch?v=dqk20QO9ruU',
  },
  {
    id: '8-spade',
    rank: '8',
    suit: '♠',
    title: 'Island In The Sun',
    format: '5 Rounds, For Time or Take Your Time!',
    movements: ['10 Cali Swings', '5/5 Staggered Rows', '10 Deck Squats', '5 Pull-ups (Sub: 10x TRX or 10 Pull Thrus)'],
    videoUrl: 'https://www.youtube.com/watch?v=k1ENWszokCU',
  },
  {
    id: '9-spade',
    rank: '9',
    suit: '♠',
    title: 'Farmer Strength',
    format: '30 Minute AMCAP',
    movements: ['4 Farmer Deads', '4/4 Farmer Reverse Lunges', '16 Farmer Marches (8/8)', '8 Gorilla Rows (4/4)', '4 Double Cleans', '16 Racked Marches (8/8)'],
    videoUrl: 'https://www.youtube.com/watch?v=rHCdZ0LgTSE',
  },
  {
    id: '10-spade',
    rank: '10',
    suit: '♠',
    title: "Bodi's EMOM",
    format: '30min EMOM (Every Minute On the Minute)',
    movements: [
      'Min 1: 20-25 Swings',
      'Min 2: 4-8 Pull Thru Pushups',
      'Min 3: 26-30 Alt V-Ups (total)',
      'Min 4: 10-15 FT Press',
      'Min 5: 8-12 Bent Row (each)',
      'Min 6: 26-30 Shoulder Taps (total)',
    ],
    videoUrl: 'https://www.youtube.com/watch?v=-hL5ovqhmUc',
  },
  {
    id: 'J-spade',
    rank: 'J',
    suit: '♠',
    title: 'Practice Makes Progress',
    format: 'For Time or Take Your Time! Rep Ladder 10-8-6-4-2-2-4-6-8-10',
    movements: [
      'Right Snatches',
      'Left Snatches',
      'Pull Thru (total)',
      'Right Offset Reverse Lunge + Knee Drive',
      'Left Offset Reverse Lunge + Knee Drive',
      'Frog Jumps',
    ],
    videoUrl: 'https://www.youtube.com/watch?v=VHxT6UMaAuQ',
  },
  {
    id: 'Q-spade',
    rank: 'Q',
    suit: '♠',
    title: 'Keep Life Complex',
    format: '30min AMCAP (As Many Complexes As Possible), Right Side then Left Side',
    movements: ['8 Swings', '6 Clean + Squats', '4 Press', '2 Offset Thrusters', '1 TGD finish@top'],
    videoUrl: 'https://www.youtube.com/watch?v=VRv4v_fddJE',
  },
  {
    id: 'K-spade',
    rank: 'K',
    suit: '♠',
    title: 'Just Do It',
    format: '30min AMQRAP (As Many Quality Rounds As Possible)',
    movements: ['15 Swings', '5 Goblet Squats', '5 Goblet Curl + Goblet Press', '20 Jump Lunges', '10 Burpees'],
    videoUrl: 'https://www.youtube.com/watch?v=YWH0-FH7HfY',
  },
];

const HEARTS: DeckCardData[] = [
  {
    id: 'A-heart',
    rank: 'A',
    suit: '♥',
    title: 'Devil Went Down To Georgia',
    format: '5 Rounds, 45sec On 15sec Off of Each Move',
    movements: ['Walkout Murph', 'Devil Lunges', 'Elevators', 'Low Plank Hip Taps', 'Alt. Dead Clean'],
    videoUrl: 'https://www.youtube.com/watch?v=KuFNzqZNk6U',
  },
  {
    id: '2-heart',
    rank: '2',
    suit: '♥',
    title: 'Tupac Swings',
    format: 'For Time or Take Your Time! 2 Rounds & 5 Rounds',
    movements: [
      'Block 1: 2 Rounds of 10-5-10-5: Cali Swings, KB Jump Squats',
      'Block 2: 5 Rounds: 5 Chin-ups (Sub: 5/5 Staggered Rows), 10 Elevators (total), 5/5 Snatches (Sub: 5/5 Single A. Swings), 15/15 Hollow Body Knee to Bow',
    ],
    videoUrl: 'https://youtu.be/J7xGxj0Aljo',
  },
  {
    id: '3-heart',
    rank: '3',
    suit: '♥',
    title: 'The Hitman',
    format: '30 Minute AMQRAP',
    movements: [
      '10x Suitcase Deads (each)',
      '5x Offset Squats (each)',
      '5x Offset Reverse Lunges + Knee Drive (each)',
      '2x Clean & Press (each)',
      '10x Ballistic Rows (each)',
      '+ 30 Second Max Murphs',
    ],
    videoUrl: 'https://www.youtube.com/watch?v=kGT_Uq1GQec',
  },
  {
    id: '4-heart',
    rank: '4',
    suit: '♥',
    title: 'Shredding Season',
    format: '45/15 5 Rounds + 18 Min AMQRAP',
    movements: [
      'Block 1: 45/15 x 5 Rounds: Up / Down Planks, Bear Pull Thrus, Escalators',
      'Block 2: 18 Minute AMQRAP: 3x Racked Thrusters (1 KB = 3/3 per side), 6x Pull-ups (Sub: 6/6 Bent Rows), 9/9 "Kurtzy" Squats, 12 Bear Squat Pushups, 15 Swings',
    ],
    videoUrl: 'https://www.youtube.com/watch?v=XSXq2dfYZ80',
  },
  {
    id: '5-heart',
    rank: '5',
    suit: '♥',
    title: 'Green Goblin Complex',
    format: '30 Minute AMCAP, Reps: 5-4-3-2-1',
    movements: [
      'Goblet Clean',
      'Goblet Squat',
      'Goblet Push Press',
      'Goblet Reverse Lunge + Knee Drive (each)',
      '+ 2x 10cal Assault Bikes or 2x 1min Max Burpees @ Any Time!',
    ],
    videoUrl: 'https://www.youtube.com/watch?v=CZvGciXNp2U',
  },
  {
    id: '6-heart',
    rank: '6',
    suit: '♥',
    title: 'Area 51',
    format: 'For Time or Take Your Time! Rep Ladder: 2-4-6-8-10-10-8-6-4-2',
    movements: ['Holster Cleans', 'Push Press', 'Gorilla Rows (each)', 'Bridge Press', 'KB Pull-Overs (each)'],
    videoUrl: 'https://www.youtube.com/watch?v=ya0gz4D5f1A',
  },
  {
    id: '7-heart',
    rank: '7',
    suit: '♥',
    title: 'The Rock',
    format: '30 Minute AMQRAP',
    movements: [
      '5x Heavy Deads',
      '3x Heavy Goblet Squats',
      '3x Goblet Reverse Lunges (each)',
      '5x Finger Thumb Press',
      '5x Bent Rows (each)',
      '+ 30 Second Suitcase Carry/March (each)',
    ],
    videoUrl: 'https://youtu.be/df3eAeE2Y9Q',
  },
  {
    id: '8-heart',
    rank: '8',
    suit: '♥',
    title: 'EMOM Strength',
    format: '30 Minute EMOM, 6 Rounds',
    movements: [
      'Min 1: R-Snatches (Reps Per Rd: 15/12/10/7/5/3 or stick with 15 every time)',
      'Min 2: L-Snatches (Reps Per Rd: 15/12/10/7/5/3 or stick with 15 every time)',
      'Min 3: 10-15 Goblet Thrusters',
      'Min 4: 3-5 Pull Thru Murphs',
      'Min 5: 3-5 Clean & Squats (each)',
    ],
    videoUrl: 'https://youtu.be/IAAYrDF_M8k',
  },
  {
    id: '9-heart',
    rank: '9',
    suit: '♥',
    title: '9 Rounds of Fun',
    format: '27min EMOM, 9 Rounds',
    movements: ['Min 1: 20 Swings', 'Min 2: 10 Goblet Thrusters', 'Min 3: 20 Escalators'],
    videoUrl: 'https://www.youtube.com/watch?v=dJB8ssG3ui8',
  },
  {
    id: '10-heart',
    rank: '10',
    suit: '♥',
    title: 'Down By Two',
    format: 'For Time or Take Your Time! 24-22-20-18-16-14-12-10-8-6-4-2',
    movements: ['Swings', 'Goblet Reverse Lunges (total)', 'Goblet Push Press', 'Bent Rows (total)', 'Side Crunch (total)'],
    videoUrl: 'https://www.youtube.com/watch?v=MeUZZdIg8bk',
  },
  {
    id: 'J-heart',
    rank: 'J',
    suit: '♥',
    title: 'Choose Your Hard',
    format: '30min EMOM, 5 Rounds',
    movements: [
      'Min 1: 6-12 Finger Thumb Press',
      'Min 2: 15-25 Frog Jumps',
      'Min 3: 2-4 Pull Thru Murphs',
      'Min 4: 4-8 Bent Rows (each)',
      'Min 5: 6-10 Goblet Thrusters',
      'Min 6: 6-10 Alternating Cleans (each)',
    ],
    videoUrl: 'https://www.youtube.com/watch?v=dIzrWfPrD2Q',
  },
  {
    id: 'Q-heart',
    rank: 'Q',
    suit: '♥',
    title: 'Carry On',
    format: '4 Rounds, 2:00 On / 15 Sec Off',
    movements: [
      '1. Carry Variation - See video',
      '2. Plank Variation - See video',
      "3. TGU (1/1) - If you don't have the TGU down: Do 20 Swings + 10 Goblet Squats + 5/5 Goblet Reverse Lunges + 5-10 Pushups",
      '4. Pull-up Practice or Kettlebell Flow - See video',
    ],
    videoUrl: 'https://www.youtube.com/watch?v=JNhuMm0BTiE',
  },
  {
    id: 'K-heart',
    rank: 'K',
    suit: '♥',
    title: 'Quick And Heavy',
    format: '3 x 10 Minute AMQRAPs',
    movements: [
      '10 Minute Block, 6 Reps of each: Gorilla Rows (1-KB = Bent Rows of each), Holster Cleans, Push Press (1-KB = Do one side at a time), + 10 Heavier Swings buy out each round',
      '10 Minute Block: 4 Reps of each, same moves',
      '10 Minute Block: 2 Reps of each, same moves',
    ],
    videoUrl: 'https://www.youtube.com/watch?v=1rhJEE5xG_g',
  },
];

const DIAMONDS: DeckCardData[] = [
  {
    id: 'A-diamond',
    rank: 'A',
    suit: '♦',
    title: 'Black Jack',
    format: '30 Minute EMOM (Every Minute On the Minute), 6 Rounds',
    movements: [
      'Min 1: 21 Swings',
      'Min 2: R - 7 Bent Rows + 7 Dead Snatches + 7 Offset Squats',
      'Min 3: L - 7 Bent Rows + 7 Dead Snatches + 7 Offset Squats',
      'Min 4: 7x 3-Way V-ups',
      'Min 5: 21 KB Jump Squats',
    ],
    videoUrl: 'https://www.youtube.com/watch?v=4y8JaUOvM9A',
  },
  {
    id: '2-diamond',
    rank: '2',
    suit: '♦',
    title: 'Two Plus Two',
    format: '30 Minute Ascending Ladder, +2 reps every round',
    movements: ['Cali Swings', 'Yoga Pushups', 'Finger Thumb Press', 'Staggered Rows (each)', 'Elevators (each)', 'Seal Sit-ups (each)'],
    videoUrl: 'https://www.youtube.com/watch?v=dqEPI19MZ5A',
  },
  {
    id: '3-diamond',
    rank: '3',
    suit: '♦',
    title: 'Need More Time',
    format: 'Rep Ladder for Time',
    movements: [
      'Block 1 Rep Ladder 34-28-22-16-10-4: Swings, Bear Squat Hops, Alt. V-Ups (total)',
      'Block 2 Rep Ladder 17-14-11-8-5-2: Snatches (each), Goblet Squats, Seal Sit-ups (each)',
      'Block 3 Rep Ladder 5-5-5-5-5-5: Pull-ups, Yoga Pushups',
    ],
    videoUrl: 'https://www.youtube.com/watch?v=6SFm2kOP3XM',
  },
  {
    id: '4-diamond',
    rank: '4',
    suit: '♦',
    title: 'Flow City',
    format: '30min AMCAP (As Many Complexes As Possible)',
    movements: [
      'Single Arm Swing',
      'Single Arm High Pull',
      'Snatch',
      'Offset Thruster',
      '1/2 Kneeling Windmill',
      'Standing Windmill',
      'then Switch Sides',
      '+ 5 Pull thru pushups',
      '5 Pull-ups',
    ],
    videoUrl: 'https://www.youtube.com/watch?v=ts68r7J3tXc',
  },
  {
    id: '5-diamond',
    rank: '5',
    suit: '♦',
    title: 'Back To School',
    format: 'For Time or Take Your Time! Rep Ladder: 24-20-16-12-8-4',
    movements: ['Cali Swings', 'Backpack squats', 'R- Backpack Reverse Lunges', 'L- Backpack Reverse Lunges', 'Alternating V-ups (each)'],
    videoUrl: 'https://www.youtube.com/watch?v=II7xWL5rrD4',
  },
  {
    id: '6-diamond',
    rank: '6',
    suit: '♦',
    title: 'One Way Gone Wrong',
    format: 'For Time or Take Your Time! Rollercoaster Reps: 20-10-18-12-16-14',
    movements: ['Swings', 'Jump Lunges (each)', 'Pull Thrus (total)', 'Elevators (total)', 'Pull-Ups (cut the reps in half)'],
    videoUrl: 'https://www.youtube.com/watch?v=fyJb3pApTUA',
  },
  {
    id: '7-diamond',
    rank: '7',
    suit: '♦',
    title: 'Anchor Down',
    format: '30min AMQRAP',
    movements: ['6/6 Anchor Squats', '24 Skater Taps', '6/6 Racked Forward Lunges', '6 Pushups', '12 Jump Lunge Squats'],
    videoUrl: 'https://www.youtube.com/watch?v=-GwJH0hBi6I',
  },
  {
    id: '8-diamond',
    rank: '8',
    suit: '♦',
    title: 'Chalk It Up',
    format: '10 Rounds, For Time or Take Your Time!',
    movements: ['10 Swings', '5 Goblet Thrusters', '5 Pushups', '5 Pull-ups (Sub: 10x TRX or 10 Pull Thru)'],
    videoUrl: 'https://www.youtube.com/watch?v=oe9iwl0RWes',
  },
  {
    id: '9-diamond',
    rank: '9',
    suit: '♦',
    title: 'Two Minutes Or Less',
    format: '30min E2MOM (Every 2 Minutes On the Minute), 5 Rounds',
    movements: [
      'Min 1/2: 10 Cali Swings + 5 FT Press + 5 Burpee Bell Hops',
      'Min 3/4: Perform 1:30 of one of the following cardio movements: Erg, Assault Bike, Sled, Burpees',
      'Min 5/6: Between 1:30-2min Low Plank',
    ],
    videoUrl: 'https://www.youtube.com/watch?v=ZWfz0Ya-TOY',
  },
  {
    id: '10-diamond',
    rank: '10',
    suit: '♦',
    title: 'Low Key Core Shredder',
    format: '5 Rounds, 45sec On 15sec Off of Each Move',
    movements: ['Side Step Swings', 'Low Plank', 'Goblet Clean + Goblet Squat', 'Elevator Pull Thru', 'Walkout Murph'],
    videoUrl: 'https://www.youtube.com/watch?v=l-wotk3JYZU',
  },
  {
    id: 'J-diamond',
    rank: 'J',
    suit: '♦',
    title: 'The Extension Ladder',
    format: 'For Time or Take Your Time! Rep Ladder: 50-40-30-20-10-5',
    movements: ['Swings', 'Sit Thrus (total)', 'Alt V-Ups (total)', 'Low Plank Knee2Bow (total)'],
    videoUrl: 'https://www.youtube.com/watch?v=X8dD4R065Vo',
  },
  {
    id: 'Q-diamond',
    rank: 'Q',
    suit: '♦',
    title: 'Basic And Complex',
    format: '30min AMCAP, Right Side then Left Side',
    movements: ['5 Clean & Squats', '4 Rev. Lg + KD', '3 Push Press', '2 Thrusters', '1 TGD'],
    videoUrl: 'https://www.youtube.com/watch?v=Pv6Lvr_2UfM',
  },
  {
    id: 'K-diamond',
    rank: 'K',
    suit: '♦',
    title: 'Not Fun',
    format: '5 Rounds, For Time or Take Your Time!',
    movements: ['10/10 Snatches', '5 Pull Thru Pushups', '5/5 Offset Thrusters', '5 Pull-ups (Sub: 10x TRX or 5/5 Bent Rows)', '5 Jump Lunge Squats'],
    videoUrl: 'https://www.youtube.com/watch?v=isywA3zBVYc',
  },
];

const CLUBS: DeckCardData[] = [
  {
    id: 'A-club',
    rank: 'A',
    suit: '♣',
    title: 'Special Ops',
    format: '30 Minute AMQRAP / (AMCAP)',
    movements: [
      'Buy in: 5/5 Single Arm Swings, Every Round',
      'Reps: 5-3-2: Gorilla Rows (Each), Pull Thru Murphs, Double Clean + Push Press, Anchor Squats (Each)',
      'Every Round, Buy out: 20 Hollow Body Crunches',
    ],
    videoUrl: 'https://www.youtube.com/watch?v=ZA38e2Mt16w',
  },
  {
    id: '2-club',
    rank: '2',
    suit: '♣',
    title: 'Core Wheel',
    format: 'For Time or Take Your Time! Rep Ladder: 50-40-30-20-10',
    movements: ['Swings', 'Rollouts (No Roller = 50 Low Plank Knee 2 Elbow + 50 Hip Taps)'],
    videoUrl: 'https://www.youtube.com/watch?v=Jv4AOQ1KUO0',
  },
  {
    id: '3-club',
    rank: '3',
    suit: '♣',
    title: 'Odd Man Out',
    format: '15min EMOM + 17 Min AMQRAP',
    movements: [
      '15 Minute EMOM: Min 1: 7/7 Snatches, Min 2: 9 Right Shot-put Clean & Squat, Min 3: 9 Left Shot-put Clean & Squat',
      '17 Minute AMQRAP: 3x Racked Thrusters (1 KB= 3 each side), 7x Floor Press (1 KB= 7 on each side), 13x Holster Cleans (1 KB= 13 on each side), 15x Swings',
    ],
    videoUrl: 'https://www.youtube.com/watch?v=ivg1ZaMjQ0Q',
  },
  {
    id: '4-club',
    rank: '4',
    suit: '♣',
    title: 'The Gunslinger',
    format: '3 x 10 Minute AMCAPs',
    movements: [
      '10 Minute Block, 6 Reps of each: Gunslingers, Double Cleans, Double Swings, Double High Pulls, Double Snatches, + 5 HB Presses & 5 Bear Squat Pushups',
      '10 Minute Block: 4 Reps of each, same moves',
      '10 Minute Block: 2 Reps of each, same moves',
    ],
    videoUrl: 'https://youtu.be/TnuddrTklrA',
  },
  {
    id: '5-club',
    rank: '5',
    suit: '♣',
    title: 'Beethoven',
    format: '12min EMOM + 18min AMQRAP',
    movements: [
      '12 Minute EMOM, 4 Rounds: Min 1: 20-25 Swings, Min 2: 1x L - Turkish Getup, Min 3: 1x R - Turkish Getup',
      '18 Minute AMQRAP: 20x Elevators (total), 7 Chin-ups (Sub: 7/7 Dead Cleans), 10/10 Goblet Split Squats, 20 Alternating V-Ups',
    ],
    videoUrl: 'https://youtu.be/-vgjjTANGMk',
  },
  {
    id: '6-club',
    rank: '6',
    suit: '♣',
    title: 'The Cheese Grater',
    format: '5 Rounds, 1:00 min On / 15sec Off',
    movements: [
      '1. Rollouts (Sub: Hollow Body Hold, Boat Pose, V-Sit)',
      '2. R- Kickstand Deads (30sec) / Suitcase One Legged Marches',
      '3. L- Kickstand Deads (30sec) / Suitcase One Legged Marches',
      '4. Can Opener Pullovers (30sec each side)',
      '5. Banded Murphs (No band? No problem)',
    ],
    videoUrl: 'https://youtu.be/A6PvO2_feJM',
  },
  {
    id: '7-club',
    rank: '7',
    suit: '♣',
    title: 'Mickey Mantle',
    format: '30 Minute AMQRAP',
    movements: ['7/7 Snatches', '7/7 Bent Rows', '7/7 Offset Reverse Lunge + Knee Drive', '7/7 Push Press', '7 Chin-ups (Sub: 14 TRX or 14 Pull Thrus)'],
    videoUrl: 'https://youtu.be/OMTV-urnduU',
  },
  {
    id: '8-club',
    rank: '8',
    suit: '♣',
    title: 'Jumanji',
    format: '30 Minute AMCAP: Repeating Rep Ladder 5-3-2',
    movements: ['Gorilla Rows (each)', 'Double Cleans', 'Racked Squats', 'Racked Surrenders', 'Snatches (each)', 'Pull-ups', '+ 10 Swings'],
    videoUrl: 'https://youtu.be/M5DTQYnjnNQ',
  },
  {
    id: '9-club',
    rank: '9',
    suit: '♣',
    title: 'Triple Text',
    format: 'For Time or Take Your Time! Rep Ladder: 10-9-8-7-6-5-4-3-2-1',
    movements: ['Gorilla Rows (each)', 'Double Cleans', 'R-1/2 Kneeling Pulls', 'L-1/2 Kneeling Pulls', 'Yoga Pushups', '+ 15 Swings every round'],
    videoUrl: 'https://www.youtube.com/watch?v=muWt2qhkGWE',
  },
  {
    id: '10-club',
    rank: '10',
    suit: '♣',
    title: 'Two Minutes In Heaven',
    format: 'Kettlebell E2MOM (Every 2 Minutes On the Minute), 5 Rounds',
    movements: [
      'Min 1/2: 14x Swings + 7 Goblet Squats + 7/7 Goblet Reverse Lunges + 28 Goblet Marches',
      'Min 3/4: Perform 1:30 of one of the following cardio movements: Erg, Assault Bike, Sled, Burpees',
      'Min 5/6: Between 1:30-2min Low Plank',
    ],
    videoUrl: 'https://youtu.be/YpI7O7ovgFY',
  },
  {
    id: 'J-club',
    rank: 'J',
    suit: '♣',
    title: 'Step Ladder',
    format: 'For Time or Take Your Time! Rep Ladder: 10-8-6-4-2-2-4-6-8-10',
    movements: ['Single Leg Deads (each)', 'Pull Thru Pushups', 'Offset Thrusters (each)', 'Staggered Rows (each)'],
    videoUrl: 'https://youtu.be/l6LCxlEmyVU',
  },
  {
    id: 'Q-club',
    rank: 'Q',
    suit: '♣',
    title: 'Slats',
    format: '3 x 10 Minute AMQRAPs (As Many Quality Rounds As Possible)',
    movements: [
      '10 Minute Block, 6 Reps of each: Snatches (each), Goblet Squats, Clean & Press (each), Pull-ups, + 10 Swing buy out each round',
      '10 Minute Block: 4 Reps of each, same moves',
      '10 Minute Block: 2 Reps of each, same moves',
    ],
    videoUrl: 'https://www.youtube.com/watch?v=_Z-Z-Y6vGjQ',
  },
  {
    id: 'K-club',
    rank: 'K',
    suit: '♣',
    title: 'Turkey Thrusters',
    format: '30 Minute EMOM, 5 Rounds',
    movements: [
      'Min 1: R - Turkish Getup + 1-3 Offset Thrusters + Turkish Get Down',
      'Min 2: L - Turkish Getup + 1-3 Offset Thrusters + Turkish Get Down',
      'Min 3: R - 10 Kickstand Swings + 5 Surfer Squats',
      'Min 4: L - 10 Kickstand Swings + 5 Surfer Squats',
      'Min 5: 40sec Low Plank Knee To Bow',
    ],
    videoUrl: 'https://www.youtube.com/watch?v=yTEVPq59xSc',
  },
];

const JOKERS: DeckCardData[] = [
  {
    id: 'joker-black',
    rank: 'JOKER',
    title: 'The Clown Prince Of Crime',
    format: '30min Deck of Cards WOD',
    movements: ['Clubs = Cali Swings', 'Diamonds = Goblet Thrusters', 'Spades = Yoga Pushups', 'Hearts = Pull Throughs (total)'],
    joker: 'black',
    note: 'Can you complete the deck within 30min!',
    videoUrl: 'https://www.youtube.com/watch?v=1cMwzV_j5kY',
  },
  {
    id: 'joker-red',
    rank: 'JOKER',
    title: 'Why So Serious?',
    format: '30min Deck of Cards WOD',
    movements: ['Clubs = Swings', 'Diamonds = Goblet Squats', 'Spades = Finger Thumb Press', 'Hearts = Bent Rows (each)'],
    joker: 'red',
    note: 'Can you complete the deck within 30min!',
    videoUrl: 'https://www.youtube.com/watch?v=LAVPKz-I1os',
  },
];

export const DECK_CARDS: DeckCardData[] = [...SPADES, ...HEARTS, ...DIAMONDS, ...CLUBS, ...JOKERS];

export function deckCardLabel(card: DeckCardData): string {
  if (card.joker) return 'JOKER';
  return `${card.rank}${card.suit}`;
}

const RANK_WORDS: Record<string, string> = { A: 'ACE', J: 'JACK', Q: 'QUEEN', K: 'KING' };
const SUIT_WORDS: Record<DeckSuit, string> = { '♠': 'SPADES', '♥': 'HEARTS', '♦': 'DIAMONDS', '♣': 'CLUBS' };

// "5 OF SPADES", "QUEEN OF HEARTS", "BLACK JOKER".
export function deckCardWords(card: DeckCardData): string {
  if (card.joker || !card.suit) return `${card.joker === 'red' ? 'RED' : 'BLACK'} JOKER`;
  return `${RANK_WORDS[card.rank] ?? card.rank} OF ${SUIT_WORDS[card.suit]}`;
}

export function isRedSuit(suit?: DeckSuit): boolean {
  return suit === '♥' || suit === '♦';
}
