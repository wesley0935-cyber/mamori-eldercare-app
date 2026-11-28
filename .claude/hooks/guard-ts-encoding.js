#!/usr/bin/env node
/*
 * PreToolUse guard: block PowerShell text-rewrite cmdlets on source/text files.
 *
 * Why: PowerShell 5.1 reads UTF-8 files as ANSI and Set-Content / Out-File /
 * Add-Content default to the system codepage (or add a BOM with -Encoding utf8).
 * Running (Get-Content f) -replace ... | Set-Content f on a file that contains
 * Chinese text turns the whole file into mojibake. This happened once in this
 * project (ThresholdSettingsScreen.tsx) and was only recoverable via git.
 *
 * Use the Edit / Write tools for text changes instead of PowerShell string munging.
 */

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => (raw += c));
process.stdin.on('end', () => {
  let cmd = '';
  try {
    const input = JSON.parse(raw || '{}');
    cmd = (input.tool_input && input.tool_input.command) || '';
  } catch (_) {
    process.exit(0); // can't parse -> don't block
  }

  const dangerousCmdlet = /\b(Set-Content|Add-Content|Out-File)\b/i;
  const pipeToSet = /Get-Content[\s\S]*\|[\s\S]*Set-Content/i;
  const sourceExt = /\.(tsx?|jsx?|md|markdown|json|css|scss|html?|ya?ml|java|kt|gradle|xml|properties|txt)\b/i;

  const isDangerous =
    (dangerousCmdlet.test(cmd) || pipeToSet.test(cmd)) && sourceExt.test(cmd);

  if (isDangerous) {
    const out = {
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason:
          'PowerShell Set-Content/Out-File/Add-Content on source/text files corrupts UTF-8 (notably Chinese) into mojibake under PS 5.1. Use the Edit or Write tool for text changes instead.',
      },
    };
    process.stdout.write(JSON.stringify(out));
  }
  process.exit(0);
});
