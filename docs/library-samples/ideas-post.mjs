// Builds the "12 problems → solutions" Library post (category: ideas) as JSON.
// Usage: node ideas-post.mjs out.json
import fs from 'fs';

const ideas = {
  'Students and teachers': [
    ['A plain PDF resume doesn\'t show your work.', 'An interactive resume with skill filters and projects.', 'HTML, CSS, JS',
      'Put your name, jobs and skills in a `const ENV = {...}` in `script.js`; the script turns each skill into a filter button. Then **Publish**.'],
    ['Event registrations get lost in chat messages.', 'A form with validation that saves each entry.', 'Google Sheets, Apps Script',
      'Make a Sheet, deploy a small Apps Script web app that adds a row, and point your form\'s `fetch` at it.'],
    ['Students want practice tests with instant results.', 'A quiz that shows the score and explanations.', 'JS; a Sheet for practice scores',
      'Keep the questions in a `const QUESTIONS = [...]` list in `script.js`; save scores to a Sheet only if you need them.'],
    ['Class notes are scattered.', 'One shared notebook with comments and present mode.', 'Neronote',
      'Create a notebook in **Neronote**, share it with the class as view or comment, and use present mode in class.'],
  ],
  'Working professionals': [
    ['Daily status reports arrive in different formats.', 'One mobile form and a summary dashboard.', 'Sheets, Apps Script',
      'One form page writes rows to a Sheet; a second page reads the Sheet and shows totals per person and day.'],
    ['Site survey details stay on paper and in phone galleries.', 'A survey form with GPS location and photos.', 'Sheets, Drive, Apps Script',
      'Use `navigator.geolocation` for the location and a file input for photos; Apps Script saves the row and the photo to Drive.'],
    ['Managers wait for someone to prepare Excel charts.', 'Upload a CSV export and see totals and charts.', 'JS, in the browser',
      'Read the file with `FileReader`, add up the columns and draw bars with plain HTML and CSS. The data never leaves the browser.'],
    ['Preparing quotations and BOQs by hand causes mistakes.', 'A calculator for items, quantities, tax and totals, with CSV export.', 'JS',
      'Each row multiplies quantity by rate; the script adds GST and the total, then builds a CSV file to download.'],
    ['Network designs are hard to explain in text.', 'A diagram shared by read-only link.', 'Biswa Diagrams',
      'Draw it in **Diagrams** with the network icons, then share the read-only link instead of a long email.'],
  ],
  'Small businesses and teams': [
    ['Product lists go out of date.', 'A catalogue that reads from a sheet or database, so you edit data, not code.', 'Sheets or Airtable',
      'The page fetches the product list when it loads. Change a price in the Sheet and the site shows it on the next visit.'],
    ['Nobody knows what stock is left.', 'A stock tracker with low-stock highlights.', 'A database with a web API',
      'Keep items and quantities in a database with an API; the page lists them and colours any item below its limit.'],
    ['Customers ask the same questions repeatedly.', 'An FAQ assistant.', 'An AI API through the Secret Proxy, with usage limits set',
      'Save the AI key in **Secrets**, add a proxy, and set **Calls per visitor per minute** and **Calls per day** so costs stay small.'],
  ],
};

let n = 0;
let body = `Most everyday problems at school, at work or in a small shop don't need a big app. A small website fixes them. Here are 12 real problems, each with the fix, what it uses and how to start. The **Live demo** below animates each problem turning into its solution, grouped in tabs by who it's for.

## In short

- Pick the problem that sounds like yours.
- Read the one-line fix and what it uses.
- Follow "How to start", then publish it at \`https://<name>.biswa.io\`.
`;
for (const [group, list] of Object.entries(ideas)) {
  body += `\n## ${group}\n`;
  for (const [problem, solution, uses, how] of list) {
    n += 1;
    body += `\n### ${n}. ${problem}\n\n- **Solution:** ${solution}\n- **Uses:** ${uses}\n- **How to start:** ${how}\n`;
  }
}
body += `
## Before you build

- [ ] Never put an API key or password in HTML, CSS or JS. Use **Secrets** and the Secret Proxy.
- [ ] Collect only the data you need, and tell people what you collect.
- [ ] Try the page on a phone before you share it.

## Next steps

- [Publish your first artifact, step by step](https://biswa.io/library/publish-your-first-artifact-step-by-step)
- [Keep API keys safe with the Secret Proxy](https://biswa.io/library/secret-proxy-step-by-step)
- [Connect Claude or ChatGPT](https://biswa.io/help/connect-ai) and ask it to build one of these ideas with you.
`;

const post = {
  title: '12 everyday problems you can solve with a small website',
  slug: 'problems-to-solutions-12-ideas',
  category: 'ideas',
  excerpt: 'Real problems for students, professionals and small businesses, each with an animated problem-to-solution demo, what it uses and how to start building it.',
  tags: ['ideas', 'use-cases', 'students', 'small-business', 'professionals'],
  content_format: 'markdown',
  html_content: body.trim(),
  banner_url: null,
  demo_url: 'https://library-demos.biswa.io/ideas.html',
  published: false,
};
fs.writeFileSync(process.argv[2], JSON.stringify([post], null, 2) + '\n');
console.log('1 post,', n, 'ideas');
