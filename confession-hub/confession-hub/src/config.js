'use strict';
module.exports = {
  CATEGORIES: {
    love: { name: 'Love & Relationships', icon: '💘', blurb: 'Crushes, heartbreak and everything between.' },
    school: { name: 'School', icon: '🎓', blurb: 'Exams, lecturers, hostel life and classroom secrets.' },
    family: { name: 'Family', icon: '🏠', blurb: 'What never gets said at the dinner table.' },
    embarrassing: { name: 'Embarrassing Moments', icon: '🙈', blurb: 'The memories that still make you wince.' },
    secrets: { name: 'Dark Secrets', icon: '🌑', blurb: 'Things you have never told anyone.' },
    unpopular: { name: 'Unpopular Opinions', icon: '🔥', blurb: 'Say the thing you would get dragged for.' },
    random: { name: 'Random Thoughts', icon: '💭', blurb: '2am ideas with nowhere else to go.' },
  },
  REACTIONS: { like: '❤️', laugh: '😂', wow: '😮', sad: '😢', fire: '🔥', hug: '🫂' },
  REPORT_REASONS: {
    personal: 'Shares personal information', harassment: 'Harassment or hate', threat: 'Threat or violence',
    selfharm: 'Someone may be in danger', minor: 'Involves a child inappropriately', spam: 'Spam', other: 'Something else',
  },
  LIMITS: { confessionMin: 20, confessionMax: 1000, commentMin: 2, commentMax: 300 },
};
