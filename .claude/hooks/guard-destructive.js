#!/usr/bin/env node
/*
 * PreToolUse guard: force a confirmation prompt for commands / edits that can
 * cause unrecoverable loss in this project.
 *
 * Why: settings.json allowlists "adb -s:*", so e.g.
 *   adb -s R58M96VQC2W uninstall com.eldercareapp
 * would run with no prompt and wipe the elder device's pairing + AsyncStorage.
 * A hook "ask" decision overrides the allowlist and always asks the user.
 *
 * Covered:
 *   - adb uninstall / pm uninstall / pm clear (wipes app data on test phones)
 *   - prisma db push / migrate reset / migrate dev / --accept-data-loss / db execute
 *   - railway CLI commands that touch the production service or its env
 *   - curl / Invoke-RestMethod write requests (POST/PUT/PATCH/DELETE) to the production API
 *   - git history / working-tree destroyers (force push, reset --hard, clean -f, ...)
 *   - deleting / overwriting the release keystore, keystore.properties, .env,
 *     google-services.json, firebase-service-account.json (losing the keystore = can never update the app again)
 *   - Edit/Write on those same files (keystore binaries are denied outright)
 *
 * Output: permissionDecision "ask" (or "deny") with a reason. Never blocks on
 * parse errors.
 */

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => (raw += c));
process.stdin.on('end', () => {
  let input;
  try {
    input = JSON.parse(raw || '{}');
  } catch (_) {
    process.exit(0);
  }
  const tool = input.tool_name || '';
  const ti = input.tool_input || {};

  const decide = (decision, reason) => {
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: decision,
          permissionDecisionReason: reason,
        },
      }),
    );
    process.exit(0);
  };

  // ---- File edits -----------------------------------------------------------
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(tool)) {
    const p = String(ti.file_path || ti.notebook_path || '').replace(/\\/g, '/');
    if (/\.(keystore|jks)$/i.test(p)) {
      decide('deny', `[guard-destructive] Refusing to write the signing keystore (${p}). Losing or altering it means the app can never be updated again.`);
    }
    if (/(^|\/)(keystore\.properties|\.env(\.[\w-]+)?|google-services\.json|GoogleService-Info\.plist|firebase-service-account\.json)$/i.test(p)) {
      decide('ask', `[guard-destructive] Editing a secrets/config file (${p}). Confirm this change is intended.`);
    }
    process.exit(0);
  }

  // ---- Shell commands -------------------------------------------------------
  if (!/^(Bash|PowerShell)$/.test(tool)) process.exit(0);
  const cmd = String(ti.command || '');

  const rules = [
    // Android test devices
    [/\badb\b[\s\S]*\buninstall\b/i, 'adb uninstall wipes the app and its data (pairing, AsyncStorage) on the test phone.'],
    [/\bpm\s+(uninstall|clear)\b/i, 'pm uninstall / pm clear wipes app data on the test phone.'],
    [/\badb\b[\s\S]*\bshell\b[\s\S]*\brm\s+-/i, 'adb shell rm deletes files on the device.'],

    // Prisma / database
    [/--accept-data-loss/i, '--accept-data-loss lets Prisma drop columns/tables without asking.'],
    [/\bprisma\s+db\s+push\b/i, 'prisma db push applies schema changes directly and can drop data. Also: local .env is NOT the production DB.'],
    [/\bprisma\s+migrate\s+(reset|dev)\b/i, 'prisma migrate reset/dev can drop and recreate the database.'],
    [/\bprisma\s+db\s+execute\b/i, 'prisma db execute runs raw SQL against the database.'],
    [/\b(DROP|TRUNCATE)\s+(TABLE|DATABASE|SCHEMA)\b/i, 'Raw SQL DROP/TRUNCATE.'],
    [/\bDELETE\s+FROM\b/i, 'Raw SQL DELETE FROM.'],

    // Railway (production)
    [/\brailway\s+(up|down|redeploy|run|variables|variable|delete|unlink|environment)\b/i, 'Railway CLI command that affects the production service or its environment.'],

    // Write requests against the production API (creates real rows / sends real pushes)
    [/(curl|Invoke-RestMethod|Invoke-WebRequest|irm|iwr)\b[\s\S]*mamori-server-production[\s\S]*(-X\s*(POST|PUT|PATCH|DELETE)|--request\s+(POST|PUT|PATCH|DELETE)|-Method\s+(Post|Put|Patch|Delete)|\s(-d|--data[\w-]*|--json|-Body)\s)|(curl|Invoke-RestMethod|Invoke-WebRequest|irm|iwr)\b[\s\S]*(-X\s*(POST|PUT|PATCH|DELETE)|--request\s+(POST|PUT|PATCH|DELETE)|-Method\s+(Post|Put|Patch|Delete)|\s(-d|--data[\w-]*|--json|-Body)\s)[\s\S]*mamori-server-production/i,
      'Write request to the PRODUCTION API: it creates real records (e.g. leftover Pairing rows) or sends real push notifications/SMS.'],

    // Git destroyers
    [/\bgit\s+push\b[\s\S]*(--force\b|-f\b|--force-with-lease)/i, 'Force push rewrites remote history.'],
    [/\bgit\s+reset\s+--hard\b/i, 'git reset --hard discards uncommitted work.'],
    [/\bgit\s+clean\b[\s\S]*-[a-z]*f/i, 'git clean -f deletes untracked files (e.g. keystore.properties, .env are untracked!).'],
    [/\bgit\s+(checkout|restore)\s+(--\s+)?\.(\s|$)/i, 'Discards all working-tree changes.'],
    [/\bgit\s+branch\s+-D\b/i, 'Force-deletes a branch.'],
    [/\bgit\s+stash\s+(drop|clear)\b/i, 'Drops stashed work.'],
  ];

  for (const [re, why] of rules) {
    if (re.test(cmd)) decide('ask', `[guard-destructive] ${why} Confirm before running.`);
  }

  // Anything that deletes/moves/overwrites the secret files
  const secretFile = /(\.keystore|\.jks|keystore\.properties|\.env\b|google-services\.json|GoogleService-Info\.plist|firebase-service-account\.json)/i;
  const mutating = /\b(rm|del|erase|rmdir|mv|move|cp|copy|Remove-Item|Move-Item|Copy-Item|Rename-Item|ren|Clear-Content|Set-Content|Out-File)\b|>{1,2}/i;
  if (secretFile.test(cmd) && mutating.test(cmd)) {
    decide('ask', '[guard-destructive] Command may delete/overwrite the signing keystore or a secrets file. Confirm before running.');
  }
  if (/\bkeytool\b[\s\S]*-(delete|genkeypair|genkey|importkeystore|changealias|storepasswd|keypasswd)\b/i.test(cmd)) {
    decide('ask', '[guard-destructive] keytool command modifies a keystore. Confirm before running.');
  }

  process.exit(0);
});
