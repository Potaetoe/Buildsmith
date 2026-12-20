/** Group independent comparisons for one PoB2 run without sharing modified stats between trials. */
export function trialBatch(compare, db, data, signal, run) {
  if (!compare.batch) return run;
  let pending = [];
  async function flush() {
    const jobs = pending;
    pending = [];
    try {
      const rows = await compare.batch(
        db,
        data,
        signal,
        jobs.map(j => j.changes)
      );
      jobs.forEach(({ resolve, reject }, i) => {
        if (rows[i]) resolve(rows[i]);
        else reject(new Error('Unsupported trial'));
      });
    } catch {
      // Older engine adapters may not support batching. Keep fallback work bounded and sequential.
      for (const job of jobs) {
        try {
          signal.throwIfAborted();
          job.resolve(await run(job.changes));
        } catch (error) {
          job.reject(error);
        }
      }
    }
  }
  return changes =>
    new Promise((resolve, reject) => {
      pending.push({ changes, resolve, reject });
      if (pending.length === 1) queueMicrotask(flush);
    });
}
