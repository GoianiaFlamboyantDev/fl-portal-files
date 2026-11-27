const startedAt = Date.now();

const state = {
  activeRequests: 0,
  activeStreams: 0,
  requestsTotal: new Map(),
  streamBytesTotal: new Map(),
  streamDurationTotalMs: new Map(),
  streamDurationCount: new Map(),
  errorsTotal: new Map()
};

function labelsKey(labels) {
  return Object.entries(labels)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${String(value)}`)
    .join(',');
}

function formatLabels(key) {
  if (!key) return '';
  const labels = key.split(',').map((part) => {
    const index = part.indexOf('=');
    const label = part.slice(0, index);
    const value = part.slice(index + 1).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    return `${label}="${value}"`;
  });
  return `{${labels.join(',')}}`;
}

function inc(map, labels, value = 1) {
  const key = labelsKey(labels);
  map.set(key, (map.get(key) || 0) + value);
}

function observeDuration(labels, durationMs) {
  inc(state.streamDurationTotalMs, labels, durationMs);
  inc(state.streamDurationCount, labels, 1);
}

function requestStarted() {
  state.activeRequests += 1;
}

function requestFinished(labels, durationMs, bytesWritten) {
  state.activeRequests = Math.max(state.activeRequests - 1, 0);
  inc(state.requestsTotal, labels, 1);
  inc(state.streamBytesTotal, labels, bytesWritten || 0);
  observeDuration(labels, durationMs || 0);
}

function streamStarted() {
  state.activeStreams += 1;
}

function streamFinished() {
  state.activeStreams = Math.max(state.activeStreams - 1, 0);
}

function errorOccurred(labels) {
  inc(state.errorsTotal, labels, 1);
}

function renderMetricMap(lines, name, help, type, map, transform = (value) => value) {
  lines.push(`# HELP ${name} ${help}`);
  lines.push(`# TYPE ${name} ${type}`);
  for (const [key, value] of map.entries()) {
    lines.push(`${name}${formatLabels(key)} ${transform(value)}`);
  }
}

function renderMetrics(registryNames) {
  const memory = process.memoryUsage();
  const uptime = Math.floor((Date.now() - startedAt) / 1000);
  const lines = [];

  lines.push('# HELP fl_portal_media_up Service health indicator.');
  lines.push('# TYPE fl_portal_media_up gauge');
  lines.push('fl_portal_media_up 1');

  lines.push('# HELP fl_portal_media_uptime_seconds Process uptime in seconds.');
  lines.push('# TYPE fl_portal_media_uptime_seconds counter');
  lines.push(`fl_portal_media_uptime_seconds ${uptime}`);

  lines.push('# HELP fl_portal_media_active_requests Active HTTP requests.');
  lines.push('# TYPE fl_portal_media_active_requests gauge');
  lines.push(`fl_portal_media_active_requests ${state.activeRequests}`);

  lines.push('# HELP fl_portal_media_active_streams Active media streams.');
  lines.push('# TYPE fl_portal_media_active_streams gauge');
  lines.push(`fl_portal_media_active_streams ${state.activeStreams}`);

  lines.push('# HELP fl_portal_media_configured_storages Configured storage aliases.');
  lines.push('# TYPE fl_portal_media_configured_storages gauge');
  for (const name of registryNames) {
    lines.push(`fl_portal_media_configured_storages{storage="${name.replace(/"/g, '\\"')}"} 1`);
  }

  lines.push('# HELP fl_portal_media_memory_rss_bytes Resident memory size.');
  lines.push('# TYPE fl_portal_media_memory_rss_bytes gauge');
  lines.push(`fl_portal_media_memory_rss_bytes ${memory.rss}`);

  lines.push('# HELP fl_portal_media_memory_heap_used_bytes V8 heap used.');
  lines.push('# TYPE fl_portal_media_memory_heap_used_bytes gauge');
  lines.push(`fl_portal_media_memory_heap_used_bytes ${memory.heapUsed}`);

  renderMetricMap(lines, 'fl_portal_media_requests_total', 'HTTP requests by route, method, status and storage.', 'counter', state.requestsTotal);
  renderMetricMap(lines, 'fl_portal_media_stream_bytes_total', 'Bytes written by route, method, status and storage.', 'counter', state.streamBytesTotal);
  renderMetricMap(lines, 'fl_portal_media_stream_duration_seconds_sum', 'Total request duration in seconds.', 'counter', state.streamDurationTotalMs, (value) => (value / 1000).toFixed(6));
  renderMetricMap(lines, 'fl_portal_media_stream_duration_seconds_count', 'Request duration sample count.', 'counter', state.streamDurationCount);
  renderMetricMap(lines, 'fl_portal_media_errors_total', 'Errors by code and storage.', 'counter', state.errorsTotal);

  return `${lines.join('\n')}\n`;
}

module.exports = {
  requestStarted,
  requestFinished,
  streamStarted,
  streamFinished,
  errorOccurred,
  renderMetrics
};
