'use strict';
// Starter content, clearly labelled "Sample" on the site, with no invented reactions or comments.
//   node seed.js           add samples
//   node seed.js --remove  delete all samples
const db = require('./src/db');

if (process.argv.includes('--remove')) {
  console.log(`Removed ${db.prepare('DELETE FROM confessions WHERE is_sample=1').run().changes} samples.`);
  process.exit();
}
if (db.prepare('SELECT COUNT(*) n FROM confessions WHERE is_sample=1').get().n) { console.log('Samples already there.'); process.exit(); }

const samples = [
  ['embarrassing', 'I waved back at someone who was waving at the person behind me. So I kept waving and pretended I was stretching. For a full minute.'],
  ['school', 'I wrote "as discussed in class" in my exam answer for a class I had attended exactly once.'],
  ['unpopular', 'Party jollof is overrated. The one from my own pot on a quiet Sunday wins every time, and I will not be taking questions.'],
  ['love', 'I still keep the bus ticket from the day we met. We broke up two years ago and I tell everyone I am completely over it.'],
  ['family', 'My mum thinks her cooking is why I visit every weekend. It is partly that. Mostly I miss hearing her sing while she does it.'],
  ['random', 'Sometimes I rehearse arguments in the shower with people who have never once disagreed with me.'],
  ['secrets', 'Everyone thinks I have my life figured out. I have been pretending for so long that I no longer know what I actually want.'],
];
const insert = db.prepare("INSERT INTO confessions (body, category, status, is_sample, created_at) VALUES (?,?,'approved',1,?)");
samples.forEach(([category, body], i) => insert.run(body, category, Date.now() - i * 37 * 60_000));
console.log(`Added ${samples.length} samples.`);
