import { useState, type MouseEvent, type ReactNode } from 'react';
import { open } from '@tauri-apps/plugin-shell';
import { isTauri } from '../../lib/api';
import { useRudyFeed, type RudyFeed } from '../../lib/rudy-feed';
import { rudyMuted, rudyPanel } from './RudyWorkers';

type Note = { title: string; note: string; updated: string };
export type IntelligenceSnapshot = {
  research: { name: string; picks: Note[] }[];
  sources: { name: string; basis: string; last_success: string | null; note: string | null }[];
  school: { checked: string | null; due: number | null; report: Note | null; tracker: Note | null };
  calendar: { events: { title: string; start: string }[] | null; note: Note | null };
  reports: Note[];
  evaluations: Note[];
};

function NoteLink({ note, children }: { note: string; children: ReactNode }) {
  const [failed, setFailed] = useState(false);
  const href = `obsidian://open?vault=Jarvis%20Notes&file=${encodeURIComponent(note)}`;
  function openNote(event: MouseEvent<HTMLAnchorElement>) {
    if (!isTauri()) return;
    event.preventDefault();
    setFailed(false);
    void open(href).catch(() => setFailed(true));
  }
  return <>
    <a href={href} onClick={openNote} className="break-words underline underline-offset-4">{children}</a>
    {failed && <span role="alert" className={rudyMuted}> Could not open Obsidian.</span>}
  </>;
}

function DateTime({ value }: { value: string }) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return <>Unknown time</>;
  return <time dateTime={value}>{date.toLocaleString()}</time>;
}

function age(value: string, now: number) {
  const minutes = Math.floor((now - Date.parse(value)) / 60000);
  if (!Number.isFinite(minutes) || minutes < 0) return 'Age unavailable';
  if (minutes < 1) return 'Less than a minute ago';
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  return `${Math.floor(minutes / 1440)}d ago`;
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return <section className={`${rudyPanel} min-w-0 space-y-3 p-4`} aria-label={title}>
    <h2 className="text-lg font-semibold">{title}</h2>
    {children}
  </section>;
}

function NoteList({ notes }: { notes: Note[] }) {
  if (!notes.length) return <p role="status" className={rudyMuted}>No notes available.</p>;
  return <ul className="space-y-1">
    {notes.map(({ title, note }) => <li key={note}><NoteLink note={note}>{title}</NoteLink></li>)}
  </ul>;
}

export function IntelligencePanels({ feed, now }: { feed: RudyFeed<IntelligenceSnapshot>; now: number }) {
  const { data, unavailable } = feed;
  if (!data) return <p role="status" className={rudyMuted}>
    {unavailable ? 'Intelligence sources unavailable.' : 'Loading Intelligence sources…'}
  </p>;
  const { research, sources, school, calendar, reports, evaluations } = data;
  return <>
    {unavailable && <p role="status" className={rudyMuted}>Intelligence feed offline. Showing the last snapshot.</p>}
    <div className="grid gap-4 @min-[49rem]:grid-cols-2">
      <Panel title="Research feed" aria-label="View research intelligence feed">
        {research.map(({ name, picks }) => <div key={name} className="space-y-1">
          <h3 className="font-medium">{name}</h3>
          <NoteList notes={picks} />
        </div>)}
      </Panel>
      <Panel title="Source freshness" aria-label="Check source data freshness">
        <dl className="space-y-2">
          {sources.map(({ name, note, basis, last_success }) => <div key={name}>
            <dt>{note ? <NoteLink note={note}>{name}</NoteLink> : name}</dt>
            <dd className={rudyMuted}>{basis} · {last_success
              ? <><DateTime value={last_success} /> · {age(last_success, now)}</>
              : 'No successful update recorded'}</dd>
          </div>)}
        </dl>
      </Panel>
      <Panel title="School status" aria-label="View current school operational status">
        <p>Report checked {school.checked ? <DateTime value={school.checked} /> : 'time unavailable'}</p>
        <p>Assignments due (overdue and next 7 days) · {school.due ?? 'Unavailable'}</p>
        <NoteList notes={[school.report, school.tracker].filter((note) => note !== null)} />
      </Panel>
      <Panel title="Next calendar events">
        <p className={rudyMuted}>Next 3 days · Local calendar index</p>
        {calendar.events?.length ? <ul className="space-y-2">
          {calendar.events.map(({ title, start }, index) => <li key={index}>
            {title} <span className={rudyMuted}>· <DateTime value={start} /></span>
          </li>)}
        </ul> : <p>{calendar.events ? 'No upcoming events in the index.' : 'Calendar index unavailable.'}</p>}
        {calendar.note && <NoteLink note={calendar.note.note}>Open calendar operations note</NoteLink>}
      </Panel>
      <Panel title="Department reports"><NoteList notes={reports} /></Panel>
      <Panel title="Repo evaluations"><NoteList notes={evaluations} /></Panel>
    </div>
  </>;
}

export function RudyIntelligence() {
  const feed = useRudyFeed<IntelligenceSnapshot>('intelligence', 30000);
  return <IntelligencePanels feed={feed} now={Date.now()} />;
}
