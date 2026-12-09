import { useState } from 'react';
import { Data } from './data';
import { Journey } from './planner';
import { Icon, RouteBadge, fmt } from './ui';

const stopName = (data: Data, id: string) => data.stopById.get(id)?.name || id;
const walkTxt = (m: number) => `${Math.max(1, Math.round(m))} min walk`;

export function JourneyCard({ data, j, now, featured, onStop }: { data: Data; j: Journey; now: number; featured?: boolean; onStop?: (id: string) => void }) {
  const leaveIn = Math.round((j.leaveAt - now) / 60);
  const total = Math.round((j.arriveAt - j.leaveAt) / 60);
  const live = j.legs[0].source === 'live';
  const leaveTxt = leaveIn <= 0 ? 'Leave now' : leaveIn < 60 ? `Leave in ${leaveIn} min` : `Leave at ${fmt(j.leaveAt)}`;
  const [open, setOpen] = useState(!!featured);
  return (
    <article className={`journey ${featured ? 'featured' : ''} ${open ? 'open' : ''} ${leaveIn < 0 ? 'late' : ''}`}>
      <header onClick={() => setOpen(!open)} role="button" aria-expanded={open}>
        <div>
          <div className="leave">{leaveTxt}</div>
          <div className="sub">Arrive {fmt(j.arriveAt)} · {total} min{j.legs.length > 1 ? ' · 1 transfer' : ' · direct'}</div>
        </div>
        <span className={`src ${live ? 'live' : 'sched'}`}>{live ? <><i className="pulse" />Live</> : 'Timetable'}</span>
      </header>
      <div className="chain" onClick={() => setOpen(!open)}>
        <span className="walk"><Icon name="walk" />{Math.round(j.walkStart)}</span>
        {j.legs.map((l, i) => (
          <span key={i} className="chain-leg">
            <span className="arrow">›</span>
            <RouteBadge data={data} route={l.route} branch={l.branch} size="md" />
            {i < j.legs.length - 1 && <><span className="arrow">›</span><span className="walk"><Icon name="walk" />{Math.round(j.transferWalk)}</span></>}
          </span>
        ))}
        <span className="arrow">›</span>
        <span className="walk"><Icon name="walk" />{Math.round(j.walkEnd)}</span>
      </div>
      {open && (
        <ol className="steps">
          <li className="step walk-step">{walkTxt(j.walkStart)} to <button className="link" onClick={() => onStop?.(j.legs[0].from)}>{stopName(data, j.legs[0].from)}</button></li>
          {j.legs.map((l, i) => (
            <li key={i} className="step bus-step">
              <div className="step-row">
                <RouteBadge data={data} route={l.route} branch={l.branch} size="sm" />
                <span className="towards">{l.dirLabel ? `${l.dirLabel} · ` : ''}towards {l.towards}</span>
              </div>
              <div className="step-times">
                <span><b>{fmt(l.dep)}</b> board at <button className="link" onClick={() => onStop?.(l.from)}>{stopName(data, l.from)}</button>{l.source === 'scheduled' && <em> (timetable)</em>}</span>
                <span><b>{fmt(l.arr)}</b> get off at {stopName(data, l.to)} · {l.stops} stop{l.stops === 1 ? '' : 's'}</span>
              </div>
              {i < j.legs.length - 1 && <div className="step walk-step inner">{j.transferWalk < 0.5 ? 'Transfer at the same stop' : `${walkTxt(j.transferWalk)} to transfer`}</div>}
            </li>
          ))}
          <li className="step walk-step">{walkTxt(j.walkEnd)} to destination</li>
        </ol>
      )}
    </article>
  );
}
