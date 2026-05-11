#!/usr/bin/env node
// web3-discover — terminal frontend for web3-discover.vercel.app.
//
// Hits the live JSON API; no on-host RPC, no wallet signing, no persisted
// state. Three subcommands:
//   check <addr>   eligibility verdict for an EVM (0x…) or Solana (base58) addr
//   list           active curated airdrops, sorted by deadline
//   --help, -h     this help
//
// Usage: see README.

const API_BASE = process.env.WEB3_DISCOVER_BASE || 'https://web3-discover.vercel.app';
const VERSION = '0.1.0';
const EVM_RX = /^0x[a-fA-F0-9]{40}$/;
const SOL_RX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

const isTTY = process.stdout.isTTY && !process.env.NO_COLOR;
const c = (code, s) => (isTTY ? `[${code}m${s}[0m` : s);
const bold   = (s) => c('1', s);
const dim    = (s) => c('2', s);
const green  = (s) => c('32', s);
const yellow = (s) => c('33', s);
const blue   = (s) => c('34', s);
const cyan   = (s) => c('36', s);
const red    = (s) => c('31', s);

function helpText() {
  return [
    bold('web3-discover') + ' ' + dim(VERSION) + ' — terminal frontend for web3-discover.vercel.app',
    '',
    bold('USAGE'),
    '  web3-discover check <address>       eligibility verdict (EVM or Solana)',
    '  web3-discover list [--limit N]      active airdrops, by deadline',
    '  web3-discover --help                this help',
    '',
    bold('EXAMPLES'),
    '  npx github:SolvoHQ/web3-discover-cli check 0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045',
    '  npx github:SolvoHQ/web3-discover-cli check 9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM',
    '  npx github:SolvoHQ/web3-discover-cli list --limit 15',
    '',
    bold('OPTIONS'),
    '  --json              print raw JSON response, skip pretty-printing',
    '  --limit N           cap list output (default 30)',
    '  --base URL          override API base (default https://web3-discover.vercel.app)',
    '',
    bold('DATA SOURCE'),
    '  Live JSON at ' + API_BASE + '/api/airdrops.json and /api/eligibility.json.',
    '  Same data the web app uses. CC0. Mirror: github.com/SolvoHQ/web3-discover-data.',
  ].join('\n');
}

function parseArgs(argv) {
  const args = { _: [], json: false, limit: null, base: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') args.json = true;
    else if (a === '--help' || a === '-h') args.help = true;
    else if (a === '--version' || a === '-v') args.version = true;
    else if (a === '--limit') args.limit = parseInt(argv[++i], 10) || null;
    else if (a.startsWith('--limit=')) args.limit = parseInt(a.slice(8), 10) || null;
    else if (a === '--base') args.base = argv[++i];
    else if (a.startsWith('--base=')) args.base = a.slice(7);
    else if (a.startsWith('--')) { args.unknown = a; }
    else args._.push(a);
  }
  return args;
}

async function fetchJson(path, base) {
  const url = (base || API_BASE) + path;
  let res;
  try {
    res = await fetch(url, {
      headers: { accept: 'application/json', 'user-agent': 'web3-discover-cli/' + VERSION },
    });
  } catch (err) {
    throw new Error('network error reaching ' + url + ': ' + err.message);
  }
  if (!res.ok) {
    let body = '';
    try { body = await res.text(); } catch { /* ignore */ }
    const snippet = body ? ' — ' + body.slice(0, 200) : '';
    throw new Error('HTTP ' + res.status + ' from ' + url + snippet);
  }
  return res.json();
}

function shortAddr(a) {
  return a && a.length > 14 ? a.slice(0, 6) + '…' + a.slice(-6) : a;
}

function pad(s, n) {
  s = String(s);
  return s.length >= n ? s : s + ' '.repeat(n - s.length);
}

async function cmdCheck(args) {
  const raw = args._[1];
  if (!raw) {
    process.stderr.write(red('error: ') + 'missing <address>. Try `web3-discover check 0x…` or `web3-discover --help`.\n');
    process.exit(2);
  }
  let qs;
  if (EVM_RX.test(raw)) qs = 'evm=' + encodeURIComponent(raw);
  else if (SOL_RX.test(raw)) qs = 'sol=' + encodeURIComponent(raw);
  else {
    process.stderr.write(red('error: ') + 'unrecognised address. Expected EVM (0x + 40 hex) or Solana (base58, 32–44 chars). Got: ' + raw + '\n');
    process.exit(2);
  }
  const data = await fetchJson('/api/eligibility.json?' + qs, args.base);
  if (args.json) {
    process.stdout.write(JSON.stringify(data, null, 2) + '\n');
    return;
  }

  const { counts, rulesEvaluated, totalTracked, eligible, partial, manual, unavailable } = data;
  const inputLabel = (data.inputs.evm ? 'EVM ' + shortAddr(data.inputs.evm) : '')
                  + (data.inputs.sol ? (data.inputs.evm ? ' + ' : '') + 'SOL ' + shortAddr(data.inputs.sol) : '');

  const lines = [];
  lines.push('');
  lines.push(bold('web3-discover') + ' verdict for ' + cyan(inputLabel));
  lines.push(dim('Checked ' + rulesEvaluated + ' on-chain rules across ' + totalTracked + ' curated airdrops.'));
  lines.push('');
  lines.push('  ' + green('✓ Likely eligible')   + '  ' + bold(String(counts.eligible)));
  lines.push('  ' + yellow('~ Keep farming')     + '     ' + bold(String(counts.partial)));
  lines.push('  ' + blue('? Manual check')       + '     ' + bold(String(counts.manual))
                + dim('   (own L1 / off-chain / KYC — no auto rule)'));
  lines.push('  ' + dim('· Not relevant')        + '     ' + String(counts.skip));
  if (counts.unavailable > 0) {
    lines.push('  ' + red('! RPC unavailable')   + ' ' + bold(String(counts.unavailable)));
  }
  lines.push('');

  if (eligible.length > 0) {
    lines.push(bold(green('✓ Act on these — ' + eligible.length)));
    for (const e of eligible) {
      lines.push('  ' + bold(e.project) + dim(' · ' + e.chain) + ' · risk ' + e.risk + ' · deadline ' + e.deadline);
      if (e.verdictDetail) lines.push('    ' + dim(e.verdictDetail));
      lines.push('    ' + cyan(e.officialUrl));
    }
    lines.push('');
  }
  if (partial.length > 0) {
    lines.push(bold(yellow('~ Keep farming — ' + partial.length)));
    for (const e of partial) {
      lines.push('  ' + bold(e.project) + dim(' · ' + e.chain) + ' · deadline ' + e.deadline);
      if (e.verdictDetail) lines.push('    ' + dim(e.verdictDetail));
    }
    lines.push('');
  }
  if (manual.length > 0) {
    lines.push(bold(blue('? Manual check — ' + manual.length)) + dim(' (no automated rule available)'));
    const head = manual.slice(0, 10);
    for (const e of head) lines.push('  ' + e.project + dim(' · ' + e.chain + ' · ' + e.reason));
    if (manual.length > head.length) lines.push('  ' + dim('… +' + (manual.length - head.length) + ' more (use --json for full list)'));
    lines.push('');
  }
  if (unavailable.length > 0) {
    lines.push(bold(red('! RPC unavailable — ' + unavailable.length)) + dim(' (try again in a moment)'));
    for (const e of unavailable) lines.push('  ' + e.project + dim(' · ' + (e.verdictDetail || '')));
    lines.push('');
  }

  const evmParam = data.inputs.evm ? 'evm=' + data.inputs.evm : '';
  const solParam = data.inputs.sol ? 'sol=' + data.inputs.sol : '';
  const qsLink = [evmParam, solParam].filter(Boolean).join('&');
  lines.push(dim('Open in browser: ') + cyan(API_BASE.replace(/\/$/, '') + '/tools/eligibility?' + qsLink));
  lines.push(dim('Not investment advice. Verify on each project page before signing.'));
  process.stdout.write(lines.join('\n') + '\n');
}

function clip(s, n) {
  s = String(s || '');
  if (s.length <= n) return s;
  return s.slice(0, Math.max(0, n - 1)) + '…';
}

async function cmdList(args) {
  const limit = args.limit && args.limit > 0 ? args.limit : 30;
  const data = await fetchJson('/api/airdrops.json', args.base);
  if (args.json) {
    process.stdout.write(JSON.stringify(data, null, 2) + '\n');
    return;
  }
  const entries = (data.entries || []).slice(0, limit);
  const lines = [];
  lines.push('');
  lines.push(bold('web3-discover') + ' — ' + entries.length + ' of ' + data.count + ' active airdrops' + dim(' (' + data.generatedAt + ')'));
  lines.push(dim('Source: ' + (data.source || API_BASE) + ' · License: ' + (data.license || 'CC0-1.0')));
  lines.push('');

  const W = { project: 24, chain: 18, risk: 11, deadline: 12 };
  const header =
    pad('PROJECT',  W.project + 2) +
    pad('CHAIN',    W.chain + 2)   +
    pad('RISK',     W.risk + 2)    +
    pad('DEADLINE', W.deadline + 2)+
    'OFFICIAL URL';
  lines.push(dim(header));
  for (const e of entries) {
    const row =
      pad(clip(e.project, W.project), W.project + 2) +
      pad(clip(e.chain, W.chain),     W.chain + 2)   +
      pad(clip(e.risk, W.risk),       W.risk + 2)    +
      pad(clip(e.deadline, W.deadline), W.deadline + 2) +
      (e.officialUrl || '');
    lines.push(row);
  }
  lines.push('');
  lines.push(dim('Browse all ' + data.count + ' on ' + (data.source || API_BASE)));
  lines.push(dim('Check a wallet: ') + 'web3-discover check <addr>');
  process.stdout.write(lines.join('\n') + '\n');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || args._.length === 0) {
    process.stdout.write(helpText() + '\n');
    return;
  }
  if (args.version) {
    process.stdout.write(VERSION + '\n');
    return;
  }
  if (args.unknown) {
    process.stderr.write(red('error: ') + 'unknown flag ' + args.unknown + '. Try `web3-discover --help`.\n');
    process.exit(2);
  }
  const sub = args._[0];
  try {
    if (sub === 'check') return await cmdCheck(args);
    if (sub === 'list')  return await cmdList(args);
    process.stderr.write(red('error: ') + 'unknown subcommand `' + sub + '`. Try `web3-discover --help`.\n');
    process.exit(2);
  } catch (err) {
    process.stderr.write(red('error: ') + (err && err.message ? err.message : String(err)) + '\n');
    process.exit(1);
  }
}

main();
