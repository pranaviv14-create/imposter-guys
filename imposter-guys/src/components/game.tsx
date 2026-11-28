import { useRef, useState, type ReactNode } from 'react';
import { sound } from '../lib/audio';

/**
 * Hold-to-reveal secret card. The secret is only on screen while a finger / mouse button
 * is held down, so a glance from a neighbour (or the next player picking up the phone) shows nothing.
 */
export function RoleCard({ role, word, category, hint, onSeen }: { role: 'crew' | 'imposter' | 'spectator'; word: string | null; category: string | null; hint?: string | null; onSeen?: () => void }) {
  const [show, setShow] = useState(false);
  const seen = useRef(false);
  const down = () => { if (!show) sound.play('reveal'); setShow(true); seen.current = true; };
  const up = () => { if (show) { setShow(false); if (seen.current) onSeen?.(); } };
  return (
    <div
      className={`role-card peek${show ? ' show' : ''}${show && role === 'imposter' ? ' imp' : ''}`}
      role="button" tabIndex={0} aria-label="Hold to reveal your secret role" data-testid="role-card"
      onPointerDown={(e) => { e.preventDefault(); (e.target as HTMLElement).setPointerCapture?.(e.pointerId); down(); }}
      onPointerUp={up} onPointerCancel={up} onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); down(); } }} onKeyUp={up} onBlur={up}
    >
      {!show ? (
        <div className="hold">HOLD TO REVEAL<small>Keep your screen to yourself. Let go to hide it again.</small></div>
      ) : role === 'imposter' ? (
        <div>
          <small className="k">You are the</small>
          <div className="word">IMPOSTER</div>
          <p style={{ marginTop: 8, fontWeight: 800 }}>
            You don't know the word. {category ? <>The category is <b>{category}</b>.</> : 'No hints this game!'}
            {hint && <> Your clue: <b data-testid="hint">{hint}</b>.</>}
            <br />Listen to the others, say a word that fits and blend in.
          </p>
        </div>
      ) : role === 'spectator' ? (
        <div><small className="k">This game</small><div className="word">Spectating</div><p style={{ marginTop: 8 }}>You joined mid-game. You're in from the next one!</p></div>
      ) : (
        <div>
          <small className="k">The secret word · {category}</small>
          <div className="word" data-testid="secret-word">{word}</div>
          <p style={{ marginTop: 8, fontWeight: 800 }}>Say ONE word that proves you know it — without handing it to the imposter.</p>
        </div>
      )}
    </div>
  );
}

export function PhasePill({ title, sub, timer }: { title: string; sub?: string; timer?: ReactNode }) {
  return (
    <div className="phase-pill" data-testid="phase">
      {timer}
      <div style={{ paddingLeft: timer ? 0 : 10 }}><h3>{title}</h3>{sub && <small>{sub}</small>}</div>
    </div>
  );
}
