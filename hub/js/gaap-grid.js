/* Find the repeating horizontal rules and the outer edges of the GAAP count grid. */
(function (root) {
  function detect(image) {
    const {width, height, data} = image;
    const scale = width / 1200;
    const origin = width * .60;
    const step = Math.max(1, Math.round(2 * scale));
    const edgeGap = Math.max(2, Math.round(3 * scale));
    const gray = new Uint8Array(width * height);
    const edge = new Uint8Array(gray.length);
    for (let i = 0; i < gray.length; i++) {
      gray[i] = (data[i * 4] * 3 + data[i * 4 + 1] * 6 + data[i * 4 + 2]) / 10;
    }
    const offset = edgeGap * width;
    for (let i = offset; i < gray.length - offset; i++) {
      edge[i] = Math.min(60, Math.max(0, (gray[i - offset] + gray[i + offset]) / 2 - gray[i] - 3));
    }

    const from = Math.round(width * .45);
    const to = Math.round(width * .76);
    const margin = Math.ceil(width * .045);
    let best;
    for (let tilt = -40; tilt <= 40; tilt++) {
      const slope = tilt * .003;
      const profile = new Float32Array(height);
      let columns = 0;
      for (let x = from; x < to; x += step) {
        const shift = Math.round((x - origin) * slope);
        columns++;
        for (let y = margin; y < height - margin; y++) {
          profile[y] += edge[(y + shift) * width + x];
        }
      }
      let score = 0;
      for (let y = margin; y < height - margin; y++) {
        profile[y] /= columns;
        score += Math.max(0, profile[y] - 4) ** 2;
      }
      if (!best || score > best.score) best = {slope, profile, score};
    }

    const peaks = [];
    const radius = Math.max(2, Math.round(4 * scale));
    const strongest = best.profile.reduce((max, value) => Math.max(max, value), 0);
    for (let y = margin; y < height - margin; y++) {
      if (best.profile[y] < Math.max(4, strongest * .23)) continue;
      let highest = true;
      for (let d = 1; d <= radius; d++) {
        if (best.profile[y - d] >= best.profile[y] || best.profile[y + d] > best.profile[y]) highest = false;
      }
      if (highest) peaks.push(y);
    }

    // Follow the longest evenly spaced run. Permit one weak rule inside the
    // table, but never extrapolate rows beyond the first or last visible rule.
    let run = [];
    let runScore = 0;
    for (let start = 0; start < peaks.length; start++) {
      for (let next = start + 1; next < peaks.length; next++) {
        const period = peaks[next] - peaks[start];
        if (period < 12 * scale) continue;
        if (period > 40 * scale) break;
        const chain = [peaks[start], peaks[next]];
        let pitch = period;
        let hits = 2;
        let strength = best.profile[peaks[start]] + best.profile[peaks[next]];
        let index = next + 1;
        while (index < peaks.length) {
          const last = chain.at(-1);
          const target = last + pitch;
          const tolerance = pitch * .19;
          while (index < peaks.length && peaks[index] < target - tolerance) index++;
          let candidate = index;
          while (candidate + 1 < peaks.length && peaks[candidate + 1] <= target + tolerance &&
            Math.abs(peaks[candidate + 1] - target) < Math.abs(peaks[candidate] - target)) candidate++;
          if (peaks[candidate] > target + tolerance) {
            if (Math.abs(peaks[candidate] - target - pitch) > tolerance) break;
            chain.push(Math.round(target));
          }
          if (candidate >= peaks.length) break;
          const point = peaks[candidate];
          pitch = .82 * pitch + .18 * (point - chain.at(-1));
          chain.push(point);
          hits++;
          strength += best.profile[point];
          index = candidate + 1;
        }
        const score = strength * (hits / chain.length) ** 2;
        if (score > runScore) {
          runScore = score;
          run = chain;
        }
      }
    }
    if (run.length < 5 || run.length > 120) return null;
    const pitch = (run.at(-1) - run[0]) / (run.length - 1);

    // The last group of rules belongs to the handwritten Total box. Estimate
    // both table edges locally to account for a page that widens in the photo.
    function locateEdges(rows) {
      const leftLimit = Math.round(width * .30);
      const rightLimit = Math.round(width * .94);
      const scan = [];
      for (let x = leftLimit; x < rightLimit; x += step) {
        let strength = 0;
        const shift = Math.round((x - origin) * best.slope);
        for (const row of rows) {
          let maximum = 0;
          for (let d = -radius; d <= radius; d++) maximum = Math.max(maximum, edge[(row + shift + d) * width + x] || 0);
          strength += maximum;
        }
        scan.push(strength / rows.length);
      }
      const window = Math.max(2, Math.round(pitch * .45 / step));
      const threshold = Math.max(8, Math.max(...scan) * .30);
      const active = scan.map((_, i) => scan.slice(i, i + window).reduce((sum, value) => sum + value, 0) / window >= threshold);
      let first = -1;
      let last = -1;
      for (let i = 0; i < active.length; i++) {
        if (!active[i]) continue;
        const start = i;
        while (active[i + 1]) i++;
        if ((i - start + 1) * step < pitch * 1.4) continue;
        if (first < 0) first = start;
        last = i;
      }
      if (first < 0 || (last - first) * step < pitch * 9) return null;
      return {left: leftLimit + first * step + window * step / 2, right: leftLimit + last * step + window * step / 2};
    }

    const sample = Math.min(14, Math.floor(run.length / 2));
    const top = locateEdges(run.slice(0, sample));
    const bottom = locateEdges(run.slice(-sample));
    if (!top || !bottom || Math.abs(top.right - bottom.right) > pitch * 5) return null;

    return run.map((end, index) => {
      const fraction = Math.max(0, Math.min(1, (index - sample / 2) / (run.length - sample)));
      const left = top.left + (bottom.left - top.left) * fraction;
      const right = top.right + (bottom.right - top.right) * fraction;
      const start = run[index - 1] ?? end - (run[1] - end);
      return {start, end, left, right, origin, slope: best.slope};
    });
  }

  if (typeof module === "object") module.exports = detect;
  else root.detectGaapGrid = detect;
})(globalThis);
