// Exercise the same tokenizer, ONNX encoder, scorer and data as the API.
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import * as ort from 'onnxruntime-web'
import { parseIndex, wordPieces } from '../../lib/finder.ts'

const file = name => readFileSync('data/finder/' + name)
const raw = gunzipSync(file(process.argv[2] || 'scenes.gz'))
const info = JSON.parse(raw.toString('utf8', 4, raw.readUInt32LE()+4))
const catalog = parseIndex(raw)
const vocab = new Map(JSON.parse(file('vocab.json')).map((term, i) => [term, i]))
ort.env.wasm.numThreads = 1
const session = await ort.InferenceSession.create(file('minilm.onnx'), { executionProviders: ['wasm'] })
const extra = [
 [129, 'A girl works at a bathhouse after her parents turn into pigs.'],
 [508442, 'a man plays piano then switches bodies with a housecat after a near death experience'],
 [395834, 'a hunter and a wildlife worker track a killer in a snowy reserve'],
 [140607, 'a scavenger on a desert world helps a ball shaped droid evade soldiers'],
 [496243, 'poor people pretend to be unrelated employees at a rich mans house in korea'],
 [438631, 'desert sci fi prince big worms and powerful spice'],
 [545611, 'doing taxes, alternate worlds, rocks and a family owning a laundromat'],
 [32657, 'boy discovers the gods of greece still exist and his father is the one who rules water'],
 [857, 'a group of soldiers in world war two are ordered to bring one particular private home'],
 [24, 'a woman in yellow uses a sword to take revenge after a wedding massacre'],
 [1422, 'a police officer and a mob informant work undercover on opposite sides in Boston'],
 [881, 'officer and a lawyer try to uncover the truth about a violent order given to marines in Cuba'],
 [152601, 'a lonely man falls in love with the voice of his phone operating system'],
 [68718, 'a freed slave teams up with a bounty hunter to rescue his wife from a plantation'],
 [16869, 'a young jewish woman runs a cinema in Paris where a nazi premiere will take place'],
 [627, 'drug addicts in Scotland run through the city and a baby crawls on the ceiling'],
 [68, 'depressed office employee fantasizes about a flying escape from bureaucracy and paperwork'],
 [557, 'a teenager gets bitten during a school trip and wrestles for money'],
 [18785, 'three guys lose their friend during a bachelor party in vegas'],
 [350, 'a cynical fashion editor makes an assistant fetch an unreleased book for her children'],
 [773, 'a family in a van travels across america to a young girls beauty pageant'],
 [272, 'a young billionaire trains in the mountains and returns to fight criminals in a bat costume'],
 [10193, 'a college bound boy donates his toys to a daycare ruled by a pink bear'],
 [391713, 'a teenager changes her own name and clashes with her mom in sacramento'],
 [567, 'a disabled photographer watches his suspicious neighbors through a window'],
]
const cases = [
  [603, 'a computer hacker is offered two different colored pills and wakes up in a pod'],
  [27205, 'people enter dreams inside other dreams to plant a thought, there is a spinning top'],
  [157336, 'a father leaves a dusty farm to go through a wormhole and sends messages through a bookshelf'],
  [120467, 'a fancy pink hotel lobby boy helps a concierge who is accused of stealing a valuable painting'],
  [129, 'this cartoon girl works in a bathhouse for spirits and her mom and dad turn into pigs'],
  [862, 'a cowboy doll is jealous of a new astronaut action figure'],
  [105, 'a teen uses a sports car to travel to the past and makes his own mom fall for him'],
  [550, 'insomniac meets a soap salesman and they start an underground boxing club'],
  [597, 'rich girl and poor artist meet on a giant ship that hits an iceberg'],
  [78, 'detective in a rainy futuristic city hunts down artificial humans'],
  [629, 'the witness makes up a story using things he sees on a bulletin board in the police office'],
  [13, 'guy runs across america and tells his life to strangers on a bench'],
  [9806, 'a family of superheroes hides in the suburbs and the dad is an insurance salesman'],
  [10681, 'little trash robot on abandoned earth collects trinkets and finds a plant'],
  [185, 'a gang of teenagers fight in a futuristic city, the leader is made to watch violent videos with his eyes held open'],
  [11324, 'federal agents arrive by ferry at a mental asylum to investigate a missing patient'],
  [120, 'small friends leave their village with a wizard to destroy jewelry in a volcano'],
  [680, 'two hitmen in suits discuss hamburgers and a glowing briefcase'],
  [13, 'a guy sitting at a bus stop with chocolates reflects on his past'],
  [137, 'someone wakes every day on the same morning in a town with a weather predicting animal'],
  [77, 'a man loses his short term memory and uses photographs and tattoos to solve a crime'],
  [1124, 'there is a stage magician rivalry and a machine built by tesla'],
  [424, 'factory owner saves Jewish workers from the Nazis by making a list'],
  [12, 'dad crosses the ocean to get his little fish back from a dentist'],
  [807, 'two cops track a murderer copying the seven deadly sins'],
  [98, 'roman general turned slave forced to fight in the arena to avenge his family'],
  [329, 'scientists use mosquito blood in amber to bring back dinosaurs on an island'],
  [155, 'a clown robs a bank and makes passengers on two ferries choose who will survive'],
  [11, 'farm kid from a desert planet meets two robots and rescues a princess'],
  [141, 'rabbit costumes and a jet engine falling on a teenagers bedroom'],
  [525, 'two brothers try to save an orphanage by getting the band together'],
  [562, 'a cop without shoes in a skyscraper at christmas fighting terrorists'],
  [37165, 'life of an insurance salesman is being broadcast without his knowledge in a fake town'],
  [37165, 'everybody around this dude is secretly an actor and he tries to leave by boat'],
  [286217, 'astronaut stranded alone on mars grows potatoes in human waste'],
  [244786, 'young jazz drummer with an incredibly demanding music teacher throws a chair'],
  [313369, 'aspiring actress falls for a jazz pianist in Los Angeles'],
  [12155, 'girl follows a white bunny and shrinks after drinking something'],
  [278, 'banker convicted of killing his wife digs his way out through a wall in prison'],
  [1091, 'a team of american researchers in antarctica find an alien that imitates them'],
]
const counts = [0, 0, 0, 0]
for (const [id, query] of [...cases, ...extra]) {
  const ids = wordPieces(query, vocab)
  const tensor = values => new ort.Tensor('int64', BigInt64Array.from(values, BigInt), [1, ids.length])
  const output = await session.run({ input_ids: tensor(ids), attention_mask: tensor(ids.map(()=>1)), token_type_ids: tensor(ids.map(()=>0)) })
  const states = output.last_hidden_state.data
  const embedding = new Float32Array(384)
  for (let i=0; i<states.length; i++) embedding[i%384] += states[i]
  const norm = Math.hypot(...embedding)
  const dense = catalog.search(query, embedding.map(v=>v/norm)).matches
  const lexical = catalog.search(query, null).matches
  const rank = results => results.findIndex(row=>row.id===id)+1
  const r = rank(dense)
  const base = rank(lexical)
  if (base===1) counts[0]++
  if (base) counts[1]++
  if (r===1) counts[2]++
  if (r) counts[3]++
  console.log(id, base, r, dense[0]?.title, dense[0]?.id, query.slice(0,22))
}
console.log(JSON.stringify({
  films: info.movies.length, indexed: info.movies.filter(movie => movie[5]).length,
  scenes: (raw.length-4-raw.readUInt32LE())/384,
  cases: cases.length + extra.length, lexicalFirst: counts[0], lexicalTop6: counts[1], first: counts[2], top6: counts[3],
}))
