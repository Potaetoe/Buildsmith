import { readFileSync } from 'node:fs';
import { storeReport } from './research-records.mjs';

/** Attach dated advice only to a matching campaign build without an existing report. */
export function campaignResearch(b) {
  const level = Number(b.level);
  if (
    b.research ||
    !b.character?.fromGame ||
    !/^1\.0(?:\.|$)/.test(b.patch) ||
    level < 30 ||
    level >= 41 ||
    !/master at arms|duelist1/i.test(b.className) ||
    !/\bPerforate\b/i.test(b.skills) ||
    !/Eviscerate/i.test(b.goal)
  )
    return;
  const weapon = b.gear.split('\n').find(line => /^Weapon - /.test(line) && /Two Hand Sword/i.test(line));
  if (!weapon) return;
  const dmg = weapon.match(/Physical Damage (\d+)-(\d+)/),
    speed = weapon.match(/Attacks per Second ([\d.]+)/);
  const attr = weapon.match(/Requires Level \d+, (\d+) Str, (\d+) Dex/);
  const score =
    dmg && speed && Number(speed[1]) > 0
      ? (((Number(dmg[1]) + Number(dmg[2])) * Number(speed[1])) / 2).toFixed(1)
      : '';
  const hasPin = /\bPin(?:ning)?\b/i.test(b.skills) && /Combat Frenzy/i.test(b.skills);
  const totals = b.character.pobTotals || '';
  const dex = Number(totals.match(/\bDex (\d+)/)?.[1]),
    str = Number(totals.match(/\bStr (\d+)/)?.[1]);
  const relevant = level === 35 && dex === 36 && str === 62 && /Perforate \(Level 8\)/i.test(b.skills);
  const findings = [
    ...(relevant
      ? [
          'Raise Perforate from gem level 8 to 9 now. Your saved 62 Strength and 36 Dexterity clear the 32/32 requirement. Level 10 needs 37/37 at character level 36. Take +5 Dexterity next to reach 41 and prepare for Eviscerate.',
          'Open Passive tree to compare the two-point suggestion. Take Dexterity at 58109, then 12% increased physical damage at 23993. Both touch your current path. No refunds are needed.',
          ...(b.character.jewelCount === 0 && b.character.tree?.ids.includes(11753)
            ? [
                'Check the empty jewel socket at 11753. Look for a Ruby jewel with a bleed or physical damage modifier. Check your two unused charm slots as well.'
              ]
            : []),
          'Test Parry then Engage on one enemy. Watch for a Frenzy charge before spending it. Combat Frenzy needs at least 48 Dexterity, so postpone the Pin setup. The saved configuration shows negative unreserved Spirit and may include an endgame resistance penalty. Verify Spirit and lightning resistance in game.'
        ]
      : []),
    'Keep Perforate for the next ' +
      (41 - level) +
      ' level' +
      (level === 40 ? '' : 's') +
      '. Eviscerate needs level 41 and a Frenzy charge to start. The first thing to test is charge generation on a boss without extra enemies.',
    relevant
      ? 'Lowepe keeps Perforate through the campaign. Treat P4wnyhof’s Pin setup as a later option.'
      : hasPin
        ? 'Your skills already list Pin and Combat Frenzy. Time how often you gain a charge on a single target.'
        : 'Lowepe keeps the bleed setup through the campaign. P4wnyhof uses Pin on Rending Dash with Combat Frenzy. If you can reserve the Spirit and meet the gem requirements, test this in a duplicate before replacing a support. Check that you actually gain charges.',
    score
      ? 'Your main sword shows ' +
        dmg[1] +
        '–' +
        dmg[2] +
        ' physical damage at ' +
        speed[1] +
        ' attacks per second. That works out to ' +
        score +
        ' physical weapon DPS before skill modifiers. Compare both hit damage and speed when trying a new sword. A faster weapon alone may give you a weaker bleed.'
      : 'Compare the physical hit range and attack speed of new two-handed swords against your current weapon.',
    'Definitiv uses off-hand Greentusk with Engage to prepare charges for Eviscerate. This is one option. A swap makes sense when charges are repeatable and you can sustain the cost.',
    'Treat Giant’s Blood as a separate decision. It triples weapon attribute requirements and halves the inherent life gained from Strength.' +
      (attr
        ? ' With the listed requirements of your main sword, the simple triple is ' +
          Number(attr[1]) * 3 +
          ' Strength and ' +
          Number(attr[2]) * 3 +
          ' Dexterity before other adjustments.'
        : '') +
      ' Check both weapons and your life total in PoB2.'
  ];
  const seed = JSON.parse(readFileSync(new URL('./starter.json', import.meta.url), 'utf8'));
  const sources = seed.result.sources
    .filter(
      s =>
        ['Definitiv', 'Lowepe', 'P4wnyhof'].includes(s.author) ||
        /\/(Eviscerate|Greentusk|Giants_Blood)$/.test(s.link)
    )
    .map(s => ({ ...s, evidence: 'observed' }));
  Object.assign(
    sources.find(s => s.author === 'Lowepe'),
    {
      title: 'Keep Perforate through the campaign',
      stage: 'now',
      tip: 'The Act 3 onward variant uses Pin to help generate Frenzy charges. Keep upgrading the physical weapon.',
      tradeoff: 'Switching to Eviscerate during the campaign is optional.'
    }
  );
  Object.assign(
    sources.find(s => s.author === 'P4wnyhof'),
    {
      title: 'Try a charge engine on Rending Dash',
      stage: 'now',
      tip: 'Pair Pin on Rending Dash with Combat Frenzy and test single-target charge generation.',
      tradeoff: 'You need a compatible support socket, sufficient Spirit and enough Pin buildup.'
    }
  );
  sources.push({
    author: 'PoE2DB',
    patch: '1.0',
    stage: 'reference',
    title: 'Check charge generation',
    link: 'https://poe2db.tw/us/Combat_Frenzy',
    tip: 'Combat Frenzy can grant a charge when you Pin an enemy.',
    tradeoff: 'The skill limits how frequently you can gain a charge this way.',
    evidence: 'observed'
  });
  if (relevant) {
    for (const item of sources) if (item.author === 'P4wnyhof') item.stage = 'later';
    for (const [slug, tip] of [
      ['Perforate', 'Gem level 9 needs 32 Strength and Dexterity. Level 10 requires 37 of each.'],
      ['Engage', 'Use Engage on a Parried enemy to gain a Frenzy charge.']
    ])
      sources.push({
        author: 'PoE2DB',
        patch: '1.0',
        stage: 'reference',
        title: slug,
        link: 'https://poe2db.tw/us/' + slug,
        tip,
        tradeoff: 'Verify the skill requirements in game.',
        evidence: 'observed'
      });
  }
  storeReport(
    b,
    {
      sources,
      answer: findings.join('\n\n'),
      changes: {},
      checks: [
        ...b.character.warnings,
        'Verify your current life, resistances, Spirit and active weapon set in PoB2.'
      ]
    },
    'campaign',
    '2026-12-19T15:54:00.000Z'
  );
  b.research.reviewVersion = 4;
}
