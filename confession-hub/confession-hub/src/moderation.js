'use strict';
// Rule-based first-pass filter. It catches the obvious cases; a human still approves every post.

// Refused outright: the author is told why and can edit.
const BLOCK = [
  ['an email address', /[\w.+-]+\s?(@|\(at\)|\[at\])\s?[\w-]+\s?(\.|\(dot\)|\[dot\])\s?[a-z]{2,}/i],
  ['a phone number', /(?:\+?\d[\s().-]{0,2}){9,}\d/],
  ['a link or website', /(https?:\/\/|www\.|\b[a-z0-9-]{2,}\.(com|net|org|ng|io|co|me|ly|xyz|info|app|link)\b)/i],
  ['a social media handle', /(^|[\s(])@[a-z0-9_.]{3,}/i],
  ['a social media username', /\b(my|his|her|their)?\s*(ig|insta(gram)?|snap(chat)?|tiktok|telegram|whatsapp|facebook|fb|twitter)\s*(handle|username|name|id)?\s*(is|:|=)\s*\S+/i],
  ['a street address', /\b\d{1,5}[a-z]?,?\s+([a-z'-]+\s){0,3}(street|road|avenue|close|crescent|lane|drive|boulevard)\b/i],
  ['a threat', /\b(i('| a)?m (going to|gonna)|i will|i'll|we will|we'll|imma)\s+(\w+\s){0,2}(kill|murder|stab|shoot|rape|hurt|beat|attack|burn|bomb|poison)\s+(you|u|him|her|them|my|the|that|this|every)/i],
  ['abuse aimed at someone', /\b(kill yourself|kys|go (and )?die|you should die|nobody (likes|loves) you)\b/i],
  ['hateful slurs', /\b(n[i1]gg(er|a)s?|f[a4]gg?[o0]ts?|k[i1]kes?|tr[a4]nn(y|ies)|ch[i1]nks?)\b/i],
  ['advertising or spam', /\b(dm me|click (here|the link)|promo code|investment opportunity|double your money|crypto signals|forex signals|whatsapp me|loan offer|earn \$?\d+ (daily|weekly))\b/i],
  ['repeated characters or spam', /(.)\1{14,}|(\b\w+\b)(\s+\2\b){5,}/i],
];

// Accepted into the queue but highlighted for the moderator.
const FLAG = [
  ['possible crisis', /\b(suicid\w*|kill(ing)? myself|end(ing)? (my life|it all)|want(ed)? to die|don'?t want to (live|be alive|wake up)|self[- ]?harm\w*|cut(ting)? myself|hurt(ing)? myself|better off without me|no reason to live)\b/i],
  ['sexual content with possible minor', /(?=[\s\S]*\b(sex\w*|nude\w*|naked)\b)(?=[\s\S]*\b(child\w*|kid|minor|underage|1[0-7][ -]?(year|yr|yo)\w*|jss[1-3]|ss[1-3])\b)/i],
  ['may name a real person', /\b(Mr|Mrs|Miss|Ms|Dr|Prof|Pastor|Sir)\.?\s+[A-Z][a-z]+|\b[A-Z][a-z]{2,}\s[A-Z][a-z]{2,}\b/],
  ['violence or crime', /\b(kill\w*|murder\w*|rape\w*|abuse[ds]?|weapon|gun|knife)\b/i],
  ['strong language', /\b(fuck\w*|bitch\w*|slut\w*|whore\w*|asshole\w*)\b/i],
];

function normalise(text) {
  return String(text || '')
    .normalize('NFKC')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function screen(text) {
  const flags = FLAG.filter(([, re]) => re.test(text)).map(([label]) => label);
  const hit = BLOCK.find(([, re]) => re.test(text));
  // Someone in distress should see support even if another rule also matched.
  return { blocked: hit ? hit[0] : null, flags, crisis: flags.includes('possible crisis') };
}

module.exports = { screen, normalise };
