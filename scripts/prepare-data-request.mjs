import { newCase, prepareCase, saveNewCase } from './lib/data-request.mjs';

const [command, ...args] = process.argv.slice(2);
const help = `Generate a private case log or READ-ONLY operator SQL; never connects to a database.

  node scripts/prepare-data-request.mjs init access|deletion|both
  node scripts/prepare-data-request.mjs prepare CASE_UUID plan|review

Read docs/privacy-data-request-runbook.md before using real account information.
Edit the ignored case.json privately to record the subject and verification.
No passwords, authentication links, identity-document copies or API keys.`;

try {
  if (command === 'init' && args.length === 1) {
    const path = await saveNewCase(newCase(args[0]));
    console.log(`Created private case template: ${path}`);
    console.log('Record the original receipt time and subject UUID privately; the template proves no identity.');
  } else if (command === 'prepare' && args.length === 2) {
    const path = await prepareCase(args[0], args[1]);
    console.log(`Prepared read-only SQL: ${path}`);
    console.log('No query executed. Verify the intended Supabase project before running it privately.');
    console.log('The result requires operator review; it is not a customer-ready export.');
  } else if (!command || command === '--help') {
    console.log(help);
  } else {
    throw new Error(help);
  }
} catch (error) {
  // Validation errors are controlled messages, not database/credential dumps.
  console.error(error instanceof SyntaxError ? 'The private case file is not valid JSON.' : error.message);
  process.exitCode = 1;
}
