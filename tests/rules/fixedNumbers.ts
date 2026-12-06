// The numbers the rule tests were written against. Rule tests check how the
// rules behave, so they pin the handful of balance numbers they do sums with;
// tuning the shipped content (link.json, weapons.json, enemies.json) then never
// breaks them. Each file's "has the starting values" test reads the shipped
// content instead.
import type { Content } from '../../src/rules/types';

export function fixedNumbers(c: Content): Content {
  c.link.tiers = [33, 66, 90];
  c.link.loss = { perDamage: 0.6, jammerPerSec: 10 };
  c.link.settleTowardBaselinePerSec = 3;
  c.link.relic.guardCooldown = [6, 3];
  c.link.relic.counterCooldown = [4, 2];
  c.weapons.phaseStep.cooldown = 2;
  c.enemies.kinds.elite.hp = 300;
  c.enemies.kinds.elite.lunge!.damage = 20;
  return c;
}
