/**
 * shared/note-templates.mjs
 * Built-in Neronote templates: starting text plus a page style. People can also
 * save their own (table notebook_templates); those are served by the API.
 */
export const NOTE_TEMPLATES = [
  { key: 'blank', name: 'Blank', description: 'An empty page.', body: '', style: { paper: 'plain' } },
  {
    key: 'meeting', name: 'Meeting notes', description: 'Agenda, notes, decisions and action items.',
    style: { paper: 'lined', color: '#fbfaf7' },
    body: `# Meeting notes

**Date:** 
**Attendees:** 

## Agenda
1. 
2. 

## Notes
- 

## Decisions
- 

## Action items
- [ ] Who — what — by when
`,
  },
  {
    key: 'project', name: 'Project plan', description: 'Goal, scope, milestones, risks.',
    style: { paper: 'grid', color: '#eaf4ff', width: 'wide' },
    body: `# Project plan

## Goal
What does success look like?

## Scope
- In: 
- Out: 

---

## Milestones
- [ ] Milestone 1 — date
- [ ] Milestone 2 — date

## Risks
- 

## Team
- 
`,
  },
  {
    key: 'lesson', name: 'Lesson plan', description: 'Objectives, materials, activities, homework.',
    style: { paper: 'lined', color: '#fff8e7' },
    body: `# Lesson plan

**Class:**  **Duration:** 

## Learning objectives
- 

## Materials
- 

## Activities
1. Warm-up (5 min)
2. Main activity (25 min)
3. Wrap-up (10 min)

## Homework
- 
`,
  },
  {
    key: 'journal', name: 'Journal', description: 'A calm page for the day.',
    style: { paper: 'dots', color: '#f1ecff', width: 'narrow' },
    body: `# Journal

## Today I'm grateful for
- 

## What happened
 

## On my mind
 
`,
  },
  {
    key: 'weekly', name: 'Weekly planner', description: 'Priorities and a day-by-day list.',
    style: { paper: 'grid', color: '#e9f7ef', width: 'wide' },
    body: `# Week of 

## Top priorities
- [ ] To do
- [ ] To do
- [ ] To do

## Monday
- [ ] To do

## Tuesday
- [ ] To do

## Wednesday
- [ ] To do

## Thursday
- [ ] To do

## Friday
- [ ] To do

## Weekend
- 
`,
  },
  {
    key: 'checklist', name: 'Checklist', description: 'A simple list to tick off.',
    style: { paper: 'plain', color: '#ffffff', width: 'narrow' },
    body: `# Checklist

- [ ] To do
- [ ] To do
- [ ] To do
`,
  },
];

export function builtinTemplate(key) {
  return NOTE_TEMPLATES.find(t => t.key === key) || null;
}
