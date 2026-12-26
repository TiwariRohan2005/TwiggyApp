import { useState } from 'react';
import { TOOL_LABELS } from '../utils/constants.js';

export default function ToolTraceList({ traces = [] }) {
  const [expanded, setExpanded] = useState({});

  if (!traces || traces.length === 0) return null;

  return (
    <div className="mb-2 space-y-1.5">
      {traces.map((t, idx) => {
        const isOpen = Boolean(expanded[idx]);
        const label = TOOL_LABELS[t.name] || t.name;
        const badgeClass =
          t.status === 'running'
            ? 'bg-orange-50 text-orange-700 border-orange-200'
            : t.isError
              ? 'bg-red-50 text-red-700 border-red-200'
              : 'bg-green-50 text-green-700 border-green-200';

        return (
          <div key={idx} className={`rounded-lg border text-xs ${badgeClass}`}>
            <button
              type="button"
              onClick={() => setExpanded((prev) => ({ ...prev, [idx]: !prev[idx] }))}
              className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-left cursor-pointer"
            >
              <span className="font-semibold flex items-center gap-1.5">
                {t.status === 'running' ? (
                  <span className="w-2.5 h-2.5 border-2 border-orange-300 border-t-orange-600 rounded-full animate-spin inline-block" />
                ) : t.isError ? (
                  '✕'
                ) : (
                  '✓'
                )}
                <span>{label}</span>
                <code className="text-[10px] opacity-75">({t.name})</code>
              </span>
              <span className="text-[10px] opacity-80">{isOpen ? 'Hide' : 'Details'}</span>
            </button>
            {isOpen && (
              <div className="px-2.5 pb-2 pt-1 border-t border-current/10 bg-white/70 text-gray-700 space-y-1">
                {t.args && (
                  <div>
                    <span className="font-semibold">Args:</span>{' '}
                    <code className="break-all">{JSON.stringify(t.args)}</code>
                  </div>
                )}
                {t.summary && (
                  <div>
                    <span className="font-semibold">Result:</span>{' '}
                    <code className="break-all">{JSON.stringify(t.summary)}</code>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
