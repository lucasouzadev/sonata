// Leitura do link do YouTube que vira aula. Rodar: npm test
import assert from 'node:assert/strict';

import { youtubeId } from '../src/lib/youtube.ts';

const ID = 'SBNei5zu0gY';
for (const link of [
  `https://youtu.be/${ID}?si=ab8KAwAiKonFoNSM`,
  `https://www.youtube.com/watch?v=${ID}&t=90s`,
  `https://m.youtube.com/watch?app=desktop&v=${ID}`,
  `https://music.youtube.com/watch?v=${ID}`,
  `https://youtube.com/shorts/${ID}`,
  `https://www.youtube.com/live/${ID}?feature=share`,
  `https://www.youtube.com/embed/${ID}`,
  `  youtu.be/${ID}  `,
])
  assert.equal(youtubeId(link), ID, link);

// O que não é um vídeo, ou só imita o endereço, fica de fora.
for (const link of [
  'https://www.youtube.com/@canal',
  'https://www.youtube.com/watch?v=abc',
  `https://youtube.com.exemplo.com/watch?v=${ID}`,
  `https://exemplo.com/youtu.be/${ID}`,
  `javascript:alert('${ID}')`,
  'minha musica',
])
  assert.equal(youtubeId(link), null, link);

console.log('youtube: todos os casos passaram');
