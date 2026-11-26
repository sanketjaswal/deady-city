// Power-ups offered every few waves (next to the health kit).
// tier: 1 from the start, 2 from wave 6, 3 from wave 10. max = how many times it can stack.
export const POWERUPS = [
  { id: 'quickhands', name: 'Quick Hands', color: '#22e4ff', icon: 'clock', tier: 1, max: 4, desc: 'Reload 18% faster.', apply: (p) => (p.reloadMul *= 0.82) },
  { id: 'hollow', name: 'Hollow Points', color: '#ff4d5a', icon: 'bullet', tier: 1, max: 5, desc: 'Bullets deal 20% more damage.', apply: (p) => (p.damageMul *= 1.2) },
  { id: 'ironbody', name: 'Iron Body', color: '#3dff8b', icon: 'heartplus', tier: 1, max: 4, desc: '+25 max health. Your health bar grows longer.', apply: (p, g) => { g.maxHealth += 25; g.health += 25; } },
  { id: 'trigger', name: 'Hair Trigger', color: '#ffd23f', icon: 'bolt', tier: 1, max: 4, desc: 'Shoot 15% faster.', apply: (p) => (p.fireMul *= 0.85) },
  { id: 'extmag', name: 'Bigger Magazine', color: '#b18cff', icon: 'mag', tier: 1, max: 3, desc: '+2 bullets in every magazine.', apply: (p) => (p.magBonus += 2) },
  { id: 'scavenger', name: 'Scavenger', color: '#ff8a3d', icon: 'clover', tier: 1, max: 3, desc: '+8% chance that a killed zombie drops a health kit.', apply: (p) => (p.kitDrop += 0.08) },
  { id: 'weapon', name: 'New Sidearm', color: '#e9e4d8', icon: 'gun', tier: 1, max: 99, weight: 0.8, special: 'weapon', desc: 'Swap your pistol for a different one.' },
  { id: 'headhunter', name: 'Headhunter', color: '#ff2bd6', icon: 'skull', tier: 2, max: 3, desc: 'Headshots deal 50% more damage.', apply: (p) => (p.headBonus += 0.5) },
  { id: 'pierce', name: 'Piercing Rounds', color: '#7cf9ff', icon: 'pierce', tier: 2, max: 1, desc: 'Each bullet also hits the zombie behind.', apply: (p) => (p.pierce = 1) },
  { id: 'leech', name: 'Blood Leech', color: '#e0193a', icon: 'drop', tier: 2, max: 3, desc: 'Heal 2 health for every kill.', apply: (p) => (p.leech += 2) },
  { id: 'stagger', name: 'Heavy Impact', color: '#ffb000', icon: 'fist', tier: 2, max: 2, desc: 'Hits stop zombies in their tracks for longer.', apply: (p) => (p.stagger += 0.35) },
  { id: 'silver', name: 'Silver Bullets', color: '#f4f6ff', icon: 'cross', tier: 3, max: 2, desc: '+35% damage, and hit zombies slow down for 2 seconds.', apply: (p) => { p.damageMul *= 1.35; p.slow = 0.4; } },
  { id: 'secondwind', name: 'Second Wind', color: '#00ffa3', icon: 'lungs', tier: 3, max: 1, desc: 'Once per run, a killing blow leaves you at 25% health instead.', apply: (p) => (p.secondWind = 1) },
  { id: 'pumpkin', name: 'Pumpkin Rounds', color: '#ff7a00', icon: 'pumpkin', tier: 3, max: 2, desc: 'Hits splash 30% damage to zombies close by.', apply: (p) => (p.splash += 0.3) },
];

export function newPerks() {
  return { reloadMul: 1, damageMul: 1, fireMul: 1, magBonus: 0, kitDrop: 0, headBonus: 0, pierce: 0, leech: 0, stagger: 0, slow: 0, secondWind: 0, splash: 0 };
}

export function tierFor(wave) {
  return wave >= 10 ? 3 : wave >= 6 ? 2 : 1;
}

export function pickPowerup(wave, owned, weaponCount) {
  const tier = tierFor(wave);
  const pool = POWERUPS.filter((p) => p.tier <= tier && (owned[p.id] || 0) < p.max && !(p.special === 'weapon' && weaponCount < 2));
  // newer tiers are a little more likely so later rewards feel better
  const w = pool.map((p) => (p.weight || 1) * (p.tier === tier && tier > 1 ? 1.8 : 1));
  let r = Math.random() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < pool.length; i++) if ((r -= w[i]) <= 0) return pool[i];
  return pool[0];
}
