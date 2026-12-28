import { card, section, type Article, type Story } from './blog'

function edition(id: string, story: Story): Article {
  return { ...story, ...card(story), id, username: null, published: '2026-12-28T00:00:00.000Z' }
}

export const editions = [
  edition('the-case-for-going-in-blind', {
    format: 'essay', cover: 'theater',
    title: 'The case for going in blind',
    intro: 'Imagine a friend recommending a film in seven words. “You’ll love the sound of the rain.” How much more would you really want to know?',
    sections: [
      section('The smallest possible invitation', 'Spend the first twenty minutes listening for weather. By the time it arrives, you might have noticed the clatter of cups in a busy restaurant and the little breath a man takes before answering the phone. That one small clue has changed the way you listen to a whole world.'),
      section('', 'When someone asks what a film is about, the impulse is to begin with the premise. Sometimes even a careful premise tells you which of the dozen people in a room to keep an eye on. That changes how you watch the room.'),
      section('Try describing a texture', 'An easy place to start is a detail you could notice with your eyes half closed. Does conversation overlap until you feel like a guest at the table? Is the street so quiet you can hear the soles of shoes pull away from the pavement?\n\nIf a friend likes films that give them time to think, tell them how long the camera lingers after someone leaves. If they like to laugh in a crowded theater, tell them how often the audience drowned out the next line.'),
      section('Leave one thing for the walk home', 'Try saving your favorite observation for the person who comes back after watching. It gives you a reason to talk twice. The first conversation lasts a minute. The second one can take the whole train ride home.'),
    ],
  }),
  edition('three-films-for-a-long-way-home', {
    format: 'list', cover: 'road', title: 'Three films for the long way home',
    intro: 'Pick a pace for tonight’s drive. There’s a patient country road, a city full of detours and a pedal-to-the-floor sprint.',
    sections: [
      { ...section('For a quiet evening', 'The Straight Story has the speed of a long conversation on a porch. David Lynch gives the fields and faces of the American Midwest equal attention. I’d save this for a night when you have no interest in checking the time.'), film: { id: 404, title: 'The Straight Story' } },
      { ...section('For a little company', 'In Night on Earth, the back seat is practically a theater seat. A small change in the way someone looks in a rearview mirror is enough to swing the mood of an entire conversation. A good pick if everyone in the room has a different sense of humor.'), film: { id: 339, title: 'Night on Earth' } },
      { ...section('For a second wind', 'Mad Max: Fury Road keeps the geography of a chase remarkably clear. Notice how often the thing you want to follow sits right in the middle of the frame. Your eyes hardly have to move, even as everything else does. An intense, violent choice for an adult crowd.'), film: { id: 76341, title: 'Mad Max: Fury Road' } },
    ],
  }),
  edition('one-location-three-looks', {
    format: 'diary', cover: 'camera', title: 'One location, three looks',
    intro: 'A field exercise for filmmakers with one camera, an afternoon and a patch of changing light.',
    sections: [
      section('Start with the sound', 'Stand in the place where you want your actor to stand. Listen for a full minute. A road behind a bank of trees can make a beautiful clearing sound like a busy parking lot. Record a little room tone before you decide to stay.'),
      section('Shoot the same gesture three times', 'Ask a friend to walk up to a bench and sit. First, stand far enough away to see where the path goes. For the second take, get close enough to see their hands. For the third, put the camera behind a tree and let the trunk obscure part of the gesture. Keep the action at the same speed every time.'),
      section('Screen the takes separately', 'Give each viewer just one version. Ask what kind of day the person on the bench had. If you get three different answers, you have a useful clue about what distance and framing are doing for you.\n\nTry it once more with the sound turned down. Which version changes the most?'),
    ],
  }),
  edition('before-sunrise-at-walking-speed', {
    format: 'review', cover: 'train', title: 'Before Sunrise, at walking speed',
    intro: 'Richard Linklater gives two people enough time to change their minds in the middle of a sentence. That’s where the romance lives.',
    sections: [
      { ...section('What to listen for', 'My favorite sound in Before Sunrise is a hesitation. Ethan Hawke and Julie Delpy let their sentences trail away, then reach for something more precise. The little corrections are often funnier than the jokes. They sound like people trying to work out how much of themselves they’re willing to show.'), film: { id: 76, title: 'Before Sunrise' } },
      section('A city with its own tempo', 'Vienna gives the conversations a rhythm. A narrow street pulls the two walkers close together. A square lets them drift apart. Even when the talk gets a little too pleased with its own cleverness, the simple business of choosing where to walk keeps the film grounded.'),
      section('Who should watch', 'Save this for an evening when you want the pleasure of overhearing an unusually good conversation. If you’re watching with someone else, leave time afterward for a walk of your own.'),
    ],
  }),
]
