/** Problem → solution ideas shown on the Library page. Each has an animated scene (components/ideas/IdeaScene). */
export type IdeaGroup = "students" | "professionals" | "business";

export interface IdeaStep { title: string; text: string }
export interface Idea {
  id: string;
  n: string;
  group: IdeaGroup | "start";
  problem: string;
  solution: string;
  uses: string[];
  example: string;
  why: string; // what the problem costs, shown on the problem step
  steps: IdeaStep[];
  post?: string; // Library post slug for the full guide
}

export const IDEA_GROUPS: { id: IdeaGroup; label: string; color: string }[] = [
  { id: "students", label: "Students & teachers", color: "var(--accent)" },
  { id: "professionals", label: "Working professionals", color: "#0f9f6e" },
  { id: "business", label: "Small businesses & teams", color: "#d97706" },
];

export const PUBLISH_GUIDE: Idea = {
  id: "publish", n: "00", group: "start",
  problem: "Your page only lives on your computer.",
  why: "Nobody can open a file on your laptop. Sending screenshots or zip files is slow and breaks on phones.",
  solution: "Publish it as an artifact with its own link.",
  uses: ["Biswa Studio"],
  example: "You made a small \"Hello, world\" page and want friends to open it on their phones.",
  post: "publish-your-first-artifact-step-by-step",
  steps: [
    { title: "Create a new artifact", text: "In My artifacts click New artifact, type a name such as my-first-site, then click Create & open editor." },
    { title: "Write your page", text: "Pages are listed under PAGES. Write HTML in index.html, styles in style.css and code in script.js. It saves as you type." },
    { title: "Check the live preview", text: "The Live preview shows the page as visitors will see it. Fix anything that looks wrong before you share it." },
    { title: "Publish with a subdomain", text: "Click Publish, type a subdomain, wait for Available, then click Publish. Your site is live at my-first-site.biswa.io." },
  ],
};

export const IDEAS: Idea[] = [
  {
    id: "resume", n: "01", group: "students",
    problem: "A plain PDF resume doesn't show your work.",
    why: "A recruiter sees one flat page. Your six projects, your code and your designs stay hidden.",
    solution: "An interactive resume with skill filters and projects.",
    uses: ["HTML", "CSS", "JS"],
    example: "Priya is a final-year student with 6 projects and a one-page PDF.",
    post: "problems-to-solutions-12-ideas",
    steps: [
      { title: "Put your details in one list", text: "Keep your name, skills and projects in a const ENV = {...} at the top of script.js, so you edit data, not layout." },
      { title: "Turn skills into filters", text: "The script makes a button for each skill. Click Code and only the code projects stay; the rest fade out." },
      { title: "Share one link", text: "Publish it as priya.biswa.io and put that link on your PDF, LinkedIn and email signature." },
    ],
  },
  {
    id: "register", n: "02", group: "students",
    problem: "Event registrations get lost in chat messages.",
    why: "Names, classes and phone numbers are buried between \"good morning\" messages, and some never get counted.",
    solution: "A form with validation that saves each entry.",
    uses: ["Google Sheets", "Apps Script"],
    example: "The school science fair: 120 students replying in one class group.",
    steps: [
      { title: "Build a form that checks input", text: "Name, class and phone are required. A phone number without 10 digits shows a clear message before it is sent." },
      { title: "Save every entry to a Sheet", text: "A small Apps Script web app adds each submission as a new row, with the time it arrived." },
      { title: "Share the link, watch the count", text: "Post the form link once. The teacher sees every entry in the Sheet: 86 registered so far." },
    ],
  },
  {
    id: "quiz", n: "03", group: "students",
    problem: "Students want practice tests with instant results.",
    why: "Paper tests are marked days later, when students have already forgotten why they chose an answer.",
    solution: "A quiz that shows the score and explanations.",
    uses: ["JS", "Sheet for practice scores"],
    example: "A Class 10 maths quiz on powers: 10 questions.",
    steps: [
      { title: "Write the questions as a list", text: "Each question has its options, the right answer and a one-line explanation, kept in const QUESTIONS = [...]." },
      { title: "Check the answer instantly", text: "Pick 32 for 2⁵ and it turns green at once, with the reason: 2 × 2 × 2 × 2 × 2 = 32." },
      { title: "Show the score", text: "At the end the student sees 8 / 10. If the teacher wants it, the score is also saved to a Sheet." },
    ],
  },
  {
    id: "notes", n: "04", group: "students",
    problem: "Class notes are scattered.",
    why: "Part is in WhatsApp, part is a photo of the board, part is a PDF. Nobody has the full chapter.",
    solution: "One shared notebook with comments and present mode.",
    uses: ["Neronote"],
    example: "Chapter 4 (Light) notes spread across chats, photos and PDFs.",
    steps: [
      { title: "Collect everything in one notebook", text: "Create a Neronote notebook for the chapter and paste in the text, photos and PDFs." },
      { title: "Share it with the class", text: "Share it with view or comment access. Students ask questions right next to the diagram." },
      { title: "Teach from it", text: "Use present mode in class, so the notes you teach from are the notes they revise from." },
    ],
  },
  {
    id: "status", n: "05", group: "professionals",
    problem: "Daily status reports arrive in different formats.",
    why: "Emails, photos, spreadsheets and voice notes: someone spends an hour each evening putting them together.",
    solution: "One mobile form and a summary dashboard.",
    uses: ["Sheets", "Apps Script"],
    example: "A 12-person field team sending updates every evening.",
    steps: [
      { title: "One short form on the phone", text: "Three fields: what was done, any blockers, hours worked. It takes under a minute to fill." },
      { title: "Every report becomes a row", text: "Apps Script saves each submission to the Sheet with the person's name and the date." },
      { title: "Read it on one dashboard", text: "A second page reads the Sheet and shows who has reported and totals for the day: 12 / 12 sent." },
    ],
  },
  {
    id: "survey", n: "06", group: "professionals",
    problem: "Site survey details stay on paper and in phone galleries.",
    why: "Later nobody knows which photo belongs to which site, or exactly where a pole stands.",
    solution: "A survey form with GPS location and photos.",
    uses: ["Sheets", "Drive", "Apps Script"],
    example: "Surveying 40 poles along a new cable route.",
    steps: [
      { title: "Record the location automatically", text: "The form reads the phone's GPS with navigator.geolocation: 19.81, 85.83. No typing." },
      { title: "Attach the photo", text: "Take the photo in the form. Apps Script saves it to Drive and puts its link in the same row." },
      { title: "See every site on a map", text: "Each row becomes a pin with its photo, so the office sees the whole route at once." },
    ],
  },
  {
    id: "csv", n: "07", group: "professionals",
    problem: "Managers wait for someone to prepare Excel charts.",
    why: "The numbers already exist in an export, but the chart takes days to reach the person who needs it.",
    solution: "Upload a CSV export and see totals and charts.",
    uses: ["JS", "in the browser"],
    example: "A monthly sales export from the billing software.",
    steps: [
      { title: "Drop in the CSV file", text: "The manager drags sales.csv onto the page. FileReader opens it in the browser." },
      { title: "Totals are added up", text: "The script sums each month and the year. The file never leaves the computer." },
      { title: "Charts appear at once", text: "Bars for each month and the total, ₹4,82,000, are ready in a second, not in days." },
    ],
  },
  {
    id: "quote", n: "08", group: "professionals",
    problem: "Preparing quotations and BOQs by hand causes mistakes.",
    why: "One slip, 4 × 2,150 written as 8,500, and the whole quotation total is wrong.",
    solution: "A calculator for items, quantities, tax and totals, with CSV export.",
    uses: ["JS"],
    example: "A network job: cable, switches and a rack.",
    steps: [
      { title: "Enter items, quantity and rate", text: "Cable 120 × 45, Switch 4 × 2,150, Rack 1 × 4,900. Add or remove rows as needed." },
      { title: "Every line is calculated", text: "The script multiplies each row (Switch: 8,600, not 8,500) and adds GST at 18%: 3,402." },
      { title: "Export the quotation", text: "The total, ₹22,302, is always right. Export CSV makes a file ready to send or print." },
    ],
  },
  {
    id: "network", n: "09", group: "professionals",
    problem: "Network designs are hard to explain in text.",
    why: "Paragraphs of \"port 3 goes to the second switch\" confuse clients and new team members.",
    solution: "A diagram shared by read-only link.",
    uses: ["Biswa Diagrams"],
    example: "Explaining an office network to a client.",
    steps: [
      { title: "Place the devices", text: "In Diagrams, add the internet, firewall, switch, PCs and cameras using the network icons." },
      { title: "Connect them", text: "Draw a line for each cable. The path from the internet to every camera is clear at a glance." },
      { title: "Share a read-only link", text: "Send the link. The client can look and zoom, but can't change your design." },
    ],
  },
  {
    id: "catalogue", n: "10", group: "business",
    problem: "Product lists go out of date.",
    why: "Each price change needs a developer, so the website keeps showing old prices.",
    solution: "A catalogue that reads from a sheet or database. You edit data, not code.",
    uses: ["Sheets", "or Airtable"],
    example: "A kitchenware shop with 60 products.",
    steps: [
      { title: "Keep products in a Sheet", text: "One row per product: name, price, photo link. The owner already knows how to edit a Sheet." },
      { title: "The site reads the Sheet", text: "When a visitor opens the page, it fetches the list and draws a card for each product." },
      { title: "Change a price, done", text: "Change Steel bottle from 499 to 549 in the Sheet. The site shows ₹549 on the next visit." },
    ],
  },
  {
    id: "stock", n: "11", group: "business",
    problem: "Nobody knows what stock is left.",
    why: "Items run out without warning, and someone has to count shelves to find out.",
    solution: "A stock tracker that highlights low stock.",
    uses: ["Database", "Web API"],
    example: "A grocery shop where cooking oil keeps running out.",
    steps: [
      { title: "Store items and counts", text: "Each item has a quantity and a minimum level in a small database." },
      { title: "Every sale updates the count", text: "Selling one bottle calls the API, and Oil goes from 4 to 3 straight away." },
      { title: "Low stock turns red", text: "Anything under its minimum is highlighted: Low stock: Oil (3 left). Reorder before it runs out." },
    ],
  },
  {
    id: "faq", n: "12", group: "business",
    problem: "Customers ask the same questions repeatedly.",
    why: "\"What are your timings?\" 27 times a day. Each answer interrupts real work.",
    solution: "An FAQ assistant using an AI API through the Secret Proxy, with usage limits set.",
    uses: ["AI API", "Secret Proxy"],
    example: "A clinic that gets the same questions all day.",
    steps: [
      { title: "Write down the facts", text: "Timings, address, fees, parking: the assistant answers only from this list." },
      { title: "Call the AI through the Secret Proxy", text: "The page calls /__proxy/ai/…. Your API key is added on the server, so visitors never see it." },
      { title: "Set usage limits", text: "In the proxy, set Calls per visitor per minute (5) and Calls per day (200), so costs stay small." },
    ],
  },
];
