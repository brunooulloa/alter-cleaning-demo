import test from 'node:test';
import assert from 'node:assert/strict';
import { LatestSwitch } from './motion-coordinator';

const tick = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
function rig(initial: string | null = 'A', delayedCommit = false) {
  const commits: (string | null)[] = [], pendingCommits: (() => void)[] = [];
  let active: ((done: boolean) => void) | null = null;
  let outs = 0, ins = 0, finishes = 0;
  const coordinator = new LatestSwitch<string | null>(initial, {
    out: () => { outs++; return new Promise(resolve => { active = resolve; }); },
    enter: () => { ins++; return new Promise(resolve => { active = resolve; }); },
    commit: value => { commits.push(value); if (delayedCommit) return new Promise<void>(resolve => pendingCommits.push(resolve)); },
    cancel: () => { active?.(false); active = null; },
    finish: () => { finishes++; },
  });
  return { coordinator, commits, pendingCommits, complete: () => { active?.(true); active = null; }, counts: () => ({ outs, ins, finishes }) };
}

test('requests coalesce during one exit and only the latest destination commits', async () => {
  const r = rig(); r.coordinator.request('B'); r.coordinator.request('C'); r.coordinator.request('D');
  assert.equal(r.counts().outs, 1); r.complete(); await tick();
  assert.deepEqual(r.commits, ['D']); r.complete(); await tick();
  assert.deepEqual(r.counts(), { outs: 1, ins: 1, finishes: 1 });
});
test('an entering boundary retargets once, while requesting its current target is a no-op', async () => {
  const r = rig(); r.coordinator.request('B'); r.complete(); await tick();
  r.coordinator.request('B'); assert.equal(r.counts().outs, 1);
  r.coordinator.request('C'); assert.equal(r.counts().outs, 2);
  r.complete(); await tick(); r.complete(); await tick();
  assert.deepEqual(r.commits, ['B', 'C']); assert.equal(r.counts().finishes, 1);
});
test('reduced motion cancels exit and commits the latest request exactly once', async () => {
  const r = rig(); r.coordinator.request('B'); r.coordinator.request('C'); r.coordinator.setReduced(true); await tick();
  r.coordinator.request('C'); r.coordinator.setReduced(false); await tick();
  assert.deepEqual(r.commits, ['C']); assert.equal(r.counts().ins, 0); assert.equal(r.counts().finishes, 1);
});
test('idle reduced initialization and repeated current-page requests produce no completion callbacks', async () => {
  const r = rig(); r.coordinator.setReduced(true); r.coordinator.request('A'); r.coordinator.request('A'); await tick();
  assert.deepEqual(r.counts(), { outs: 0, ins: 0, finishes: 0 }); assert.deepEqual(r.commits, []);
});
test('close then reopen invalidates the pending close and keeps the latest modal content', async () => {
  const r = rig('checkout'); r.coordinator.request(null); r.coordinator.request('receipt'); r.complete(); await tick();
  assert.deepEqual(r.commits, ['receipt']); r.complete(); await tick(); assert.equal(r.counts().finishes, 1);
});
test('a newer reduced commit ignores an older asynchronous commit completion', async () => {
  const r = rig('checkout', true); r.coordinator.request('receipt'); r.complete(); await tick();
  r.coordinator.request('adjust'); r.coordinator.setReduced(true); await tick();
  assert.deepEqual(r.commits, ['receipt', 'adjust']);
  r.pendingCommits[0](); await tick(); assert.equal(r.counts().finishes, 0);
  r.pendingCommits[1](); await tick(); assert.equal(r.counts().finishes, 1);
});
test('disposing an outgoing boundary prevents stale commits and callbacks', async () => {
  const r = rig(); r.coordinator.request('B'); r.coordinator.dispose(); r.complete(); await tick();
  assert.deepEqual(r.commits, []); assert.equal(r.counts().finishes, 0);
});
