import React from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Ear,
  LampFloor,
  Sparkles,
  UtensilsCrossed,
} from 'lucide-react';
import { evaluatePredicate, evaluatePredicates } from '../engine/validator';
import type {
  ButtonPageElement,
  HotspotPageElement,
  PageNode,
  PropIndicatorPageElement,
  RuntimeSession,
  WorkDocument,
} from '../types/schema';

interface LivingRoomViewProps {
  doc: WorkDocument;
  page: PageNode;
  session: RuntimeSession;
  toastText: string | null;
  onTriggerAction: (actionId: string) => void;
  onNavigate: (targetPageId: string) => void;
  onDismissToast: () => void;
}

const MidnightSnackPropSvg: React.FC<{ caption: string }> = ({ caption }) => (
  <div className="snack-prop-overlay">
    <svg
      width="112"
      height="72"
      viewBox="0 0 112 72"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="茶几上的海盐焦糖布丁与热牛奶"
    >
      {/* Warm wooden tray shadow */}
      <ellipse cx="56" cy="60" rx="46" ry="9" fill="rgba(12, 8, 5, 0.55)" />
      {/* Wooden tray */}
      <rect
        x="12"
        y="46"
        width="88"
        height="14"
        rx="7"
        fill="#7c4a26"
        stroke="#f59e0b"
        strokeOpacity="0.65"
        strokeWidth="1.2"
      />
      <rect x="16" y="48" width="80" height="6" rx="3" fill="#9a5f32" />

      {/* Sea-salt caramel pudding glass jar (left) */}
      <rect
        x="22"
        y="30"
        width="26"
        height="22"
        rx="6"
        fill="#fef3c7"
        stroke="#fcd34d"
        strokeWidth="1.2"
      />
      {/* Golden caramel glaze top */}
      <path
        d="M22 34C22 31.2 24.2 29 27 29H43C45.8 29 48 31.2 48 34V37C44 39 40 36 35 38C30 40 26 37 22 37V34Z"
        fill="#d97706"
      />
      {/* Tiny cream dollop & sea salt sparkle */}
      <circle cx="35" cy="28" r="3.2" fill="#fffbeb" />
      <circle cx="33" cy="27" r="0.8" fill="#fbbf24" />
      <circle cx="37" cy="27.5" r="0.8" fill="#fbbf24" />

      {/* Warm ceramic milk mug (right) */}
      <rect
        x="58"
        y="26"
        width="24"
        height="26"
        rx="5"
        fill="#fff7ed"
        stroke="#fdba74"
        strokeWidth="1.2"
      />
      <path
        d="M82 32H86C88.2 32 90 33.8 90 36V41C90 43.2 88.2 45 86 45H82"
        stroke="#fed7aa"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <ellipse cx="70" cy="28" rx="9" ry="2.5" fill="#fde68a" fillOpacity="0.7" />

      {/* Rising animated steam wisps */}
      <path
        className="steam-path"
        d="M65 21C63 17 67 14 65 10"
        stroke="#fef3c7"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeOpacity="0.8"
      />
      <path
        className="steam-path delay"
        d="M74 20C72 16 76 13 74 9"
        stroke="#fef3c7"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeOpacity="0.7"
      />

      {/* Little warm note card */}
      <rect
        x="48"
        y="40"
        width="13"
        height="11"
        rx="2"
        transform="rotate(-8 48 40)"
        fill="#fef08a"
        stroke="#f59e0b"
        strokeWidth="0.9"
      />
      <line x1="51" y1="44" x2="57" y2="43.2" stroke="#92400e" strokeWidth="1" />
      <line x1="51.4" y1="47" x2="56.5" y2="46.3" stroke="#92400e" strokeWidth="1" />
    </svg>
    <span className="snack-prop-caption">✨ {caption}</span>
  </div>
);

function renderIcon(icon?: string) {
  switch (icon) {
    case 'lamp':
      return <LampFloor size={14} />;
    case 'ear':
      return <Ear size={14} />;
    case 'utensils':
      return <UtensilsCrossed size={14} />;
    default:
      return <Sparkles size={14} />;
  }
}

export const LivingRoomView: React.FC<LivingRoomViewProps> = ({
  doc,
  page,
  session,
  toastText,
  onTriggerAction,
  onNavigate,
  onDismissToast,
}) => {
  const isDimmed = session.state.lampDimmed === true;
  const snackPlaced = session.state.snackPlaced === true;

  const indicators = page.elements.filter(
    (e): e is PropIndicatorPageElement => e.kind === 'prop_indicator',
  );
  const hotspots = page.elements.filter(
    (e): e is HotspotPageElement => e.kind === 'hotspot',
  );
  const buttons = page.elements.filter(
    (e): e is ButtonPageElement => e.kind === 'button',
  );

  const primaryButtons = buttons.filter((b) => b.variant === 'primary');
  const secondaryButtons = buttons.filter((b) => b.variant !== 'primary');

  const hasSnackHotspot = hotspots.some((h) => h.actionId === 'drop_midnight_snack');
  const navTriggers = page.headerNav || [];
  const backNav = navTriggers[0];
  const hotspotSummaryNames = hotspots
    .map((h) => h.label.split('·')[0].trim())
    .filter(Boolean)
    .slice(0, 3)
    .join(' / ');

  return (
    <div className="room-container">
      <img
        className={`room-bg-img ${isDimmed ? 'dimmed' : ''}`}
        src={page.backgroundUrl || './assets/living_room_scene.jpg'}
        alt={page.title}
      />
      <div className={`room-ambient-vignette ${isDimmed ? 'dimmed' : ''}`} />

      {/* Top translucent navigation bar */}
      <div className="room-top-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          {navTriggers.length > 0 ? (
            navTriggers.map((nav, idx) => (
              <button
                key={nav.id}
                type="button"
                className="room-back-pill"
                onClick={() => onNavigate(nav.targetPageId)}
              >
                {idx === 0 ? <ArrowLeft size={13} /> : <Sparkles size={12} />}
                <span>{nav.label}</span>
              </button>
            ))
          ) : (
            <span className="room-status-pill">{page.title}</span>
          )}
        </div>

        {indicators.map((ind) => {
          const valKey = String(session.state[ind.stateKey] ?? '');
          const text = ind.valueLabels?.[valKey] ?? valKey;
          const isPositive = valKey === 'true';
          return (
            <div
              key={ind.id}
              className={`room-status-pill ${isPositive ? 'done' : ''}`}
            >
              <span>{ind.label}：{text}</span>
            </div>
          );
        })}
      </div>

      {page.ambientText && (
        <div className="room-caption-bar">
          {page.ambientText}
        </div>
      )}

      {/* Floating Feedback Toast */}
      {toastText && (
        <div className="phone-toast" role="status">
          <div className="phone-toast-text">{toastText}</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
            {backNav && (
              <button
                type="button"
                className="studio-btn sm primary"
                onClick={() => {
                  onDismissToast();
                  onNavigate(backNav.targetPageId);
                }}
              >
                回私信
              </button>
            )}
          </div>
        </div>
      )}

      {/* When in v2.0 (bottom button mode) and snack is placed, also visually place the tray on the wooden coffee table! */}
      {!hasSnackHotspot && snackPlaced && (
        <div
          style={{
            position: 'absolute',
            left: '30%',
            top: '63%',
            width: '40%',
            display: 'flex',
            justifyContent: 'center',
            zIndex: 13,
            pointerEvents: 'none',
          }}
        >
          <MidnightSnackPropSvg caption="海盐焦糖布丁 & 热牛奶" />
        </div>
      )}

      {/* Scene Interactive Hotspots (v2.1 & v3.0) */}
      {hotspots.map((hs) => {
        if (!evaluatePredicates(hs.visibleWhen, session.state)) return null;
        const disabled =
          hs.disabledWhen && hs.disabledWhen.length > 0
            ? evaluatePredicates(hs.disabledWhen, session.state)
            : false;
        const propActive = hs.visualPropWhen
          ? evaluatePredicate(hs.visualPropWhen.predicate, session.state)
          : false;

        return (
          <button
            key={hs.id}
            type="button"
            className={`scene-hotspot ${hs.accent === 'violet' ? 'accent-violet' : ''} ${
              disabled || propActive ? 'completed' : ''
            }`}
            style={{
              left: `${hs.xPct}%`,
              top: `${hs.yPct}%`,
              width: `${hs.widthPct}%`,
              height: `${hs.heightPct}%`,
            }}
            onClick={() => onTriggerAction(hs.actionId)}
            disabled={disabled}
            title={`${hs.label} (actionId: ${hs.actionId})`}
          >
            {propActive && hs.visualPropWhen?.propType === 'midnight_snack_box' ? (
              <MidnightSnackPropSvg caption={hs.visualPropWhen.caption} />
            ) : (
              <>
                {!disabled && <span className="hotspot-pulse-dot" />}
                <span className="hotspot-label-pill">
                  {disabled && hs.completedLabel ? hs.completedLabel : hs.label}
                </span>
                {propActive && hs.visualPropWhen && hs.visualPropWhen.propType !== 'midnight_snack_box' ? (
                  <span className="hotspot-meta-tag">{hs.visualPropWhen.caption}</span>
                ) : (
                  <span className="hotspot-meta-tag">{hs.actionId}</span>
                )}
              </>
            )}
          </button>
        );
      })}

      {/* Bottom Action Dock (rendered when page contains kind: "button" elements, e.g. v2.0) */}
      {buttons.length > 0 ? (
        <div className="room-bottom-dock">
          <div className="room-dock-hint">
            <span>当前布局：底部按钮栏 ({doc.versionId})</span>
            <span className="mono">
              {primaryButtons[0] ? `action: ${primaryButtons[0].actionId}` : 'scene actions'}
            </span>
          </div>

          {primaryButtons.map((btn) => {
            const disabled =
              btn.disabledWhen && btn.disabledWhen.length > 0
                ? evaluatePredicates(btn.disabledWhen, session.state)
                : false;
            return (
              <button
                key={btn.id}
                type="button"
                className="room-primary-action-btn"
                disabled={disabled}
                onClick={() => onTriggerAction(btn.actionId)}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                  {disabled ? <CheckCircle2 size={16} /> : renderIcon(btn.icon)}
                  <span>{disabled && btn.completedLabel ? btn.completedLabel : btn.label}</span>
                </span>
                <span className="mono" style={{ fontSize: '10px', opacity: 0.85 }}>
                  {btn.actionId}
                </span>
              </button>
            );
          })}

          {secondaryButtons.length > 0 && (
            <div className="room-secondary-row">
              {secondaryButtons.map((btn) => {
                const disabled =
                  btn.disabledWhen && btn.disabledWhen.length > 0
                    ? evaluatePredicates(btn.disabledWhen, session.state)
                    : false;
                return (
                  <button
                    key={btn.id}
                    type="button"
                    className="room-secondary-btn"
                    disabled={disabled}
                    onClick={() => onTriggerAction(btn.actionId)}
                  >
                    {renderIcon(btn.icon)}
                    <span>{disabled && btn.completedLabel ? btn.completedLabel : btn.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="room-hotspot-footer-hint">
          <span>
            ✨ 热区直触模式 ({doc.versionId})：点击画面中的「
            {hotspotSummaryNames || '交互热区'}」互动
          </span>
          <span className="mono" style={{ fontSize: '10px', opacity: 0.85 }}>
            {hotspots.length} 热区
          </span>
        </div>
      )}
    </div>
  );
};
