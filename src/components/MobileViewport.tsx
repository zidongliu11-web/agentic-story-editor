import React from 'react';
import {
  BatteryCharging,
  Heart,
  MessageCircle,
  RotateCcw,
  Sofa,
  Sparkles,
  Wifi,
} from 'lucide-react';
import type {
  RuntimeSession,
  WorkDocument,
} from '../types/schema';
import { DmChatView } from './DmChatView';
import { LivingRoomView } from './LivingRoomView';

interface MobileViewportProps {
  doc: WorkDocument;
  session: RuntimeSession;
  isSending: boolean;
  lastError: string | null;
  toastText: string | null;
  onSendMessage: (text: string) => void;
  onNavigate: (targetPageId: string) => void;
  onTriggerAction: (actionId: string) => void;
  onResetSession: () => void;
  onInspectTurn: (turnId: string) => void;
  onRetryLast: () => void;
  onSwitchSimulator: () => void;
  onDismissToast: () => void;
}

const MOOD_LABELS: Record<string, string> = {
  tired_relaxed: '刚下播微困',
  touched: '被暖到了',
  cozy: '松弛开心',
};

export const MobileViewport: React.FC<MobileViewportProps> = ({
  doc,
  session,
  isSending,
  lastError,
  toastText,
  onSendMessage,
  onNavigate,
  onTriggerAction,
  onResetSession,
  onInspectTurn,
  onRetryLast,
  onSwitchSimulator,
  onDismissToast,
}) => {
  const activePage =
    doc.pages[session.currentPageId] || doc.pages[doc.opening.entryPageId] || Object.values(doc.pages)[0];
  const isScenePage = activePage.layoutType === 'scene_hotspot';
  const pageList = Object.values(doc.pages);

  const snackPlaced = session.state.snackPlaced === true;
  const moodKey = String(session.state.suwanMood ?? '');
  const moodText = MOOD_LABELS[moodKey] || moodKey || '正常';
  const affection = session.state.affection;
  const sceneEventCount = session.messages.filter((m) => m.role === 'scene_event').length;

  return (
    <main className="stage-pane">
      {/* Compact Page Switcher & Bound Version Banner */}
      <div className="stage-meta-bar">
        <div className="stage-page-switcher" role="tablist" aria-label="试玩端页面预览">
          {pageList.map((p) => {
            const active = p.id === activePage.id;
            return (
              <button
                key={p.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`stage-page-btn ${active ? 'active' : ''}`}
                onClick={() => onNavigate(p.id)}
              >
                {p.layoutType === 'dm_chat' ? <MessageCircle size={12} /> : <Sofa size={12} />}
                <span>{p.title}</span>
              </button>
            );
          })}
        </div>

        <span className="chip purple tabular">
          390px 试玩舱 · {doc.versionId}
        </span>
      </div>

      {/* 390px Realistic Smartphone Bezel */}
      <div className="phone-bezel">
        <div className="phone-screen">
          <div className={`phone-statusbar ${isScenePage ? 'overlay' : ''}`}>
            <span className="tabular">{doc.opening.sceneTimeLabel || '00:48'}</span>
            <div className="phone-island" aria-hidden="true" />
            <div className="phone-status-icons">
              <span>5G</span>
              <Wifi size={12} />
              <BatteryCharging size={14} />
            </div>
          </div>

          {activePage.layoutType === 'dm_chat' ? (
            <DmChatView
              doc={doc}
              page={activePage}
              session={session}
              isSending={isSending}
              lastError={lastError}
              onSendMessage={onSendMessage}
              onNavigate={onNavigate}
              onInspectTurn={onInspectTurn}
              onRetryLast={onRetryLast}
              onSwitchSimulator={onSwitchSimulator}
            />
          ) : (
            <LivingRoomView
              doc={doc}
              page={activePage}
              session={session}
              toastText={toastText}
              onTriggerAction={onTriggerAction}
              onNavigate={onNavigate}
              onDismissToast={onDismissToast}
            />
          )}
        </div>
      </div>

      {/* Live Runtime State HUD */}
      <section className="runtime-hud" aria-label="实时游玩运行态">
        <div className="runtime-hud-top">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
            <Sparkles size={12} color="#a78bfa" />
            <span>RuntimeState 实时沙箱（与编辑器隔离）</span>
          </span>
          <button
            type="button"
            className="studio-btn sm"
            onClick={onResetSession}
            title="清空本轮试玩会话并重置到当前版本开场状态"
          >
            <RotateCcw size={11} />
            <span>重置试玩会话</span>
          </button>
        </div>

        <div className="runtime-hud-pills tabular">
          <span className="chip blue">页面: {activePage.id}</span>
          {'snackPlaced' in session.state && (
            <span className={`chip ${snackPlaced ? 'green' : ''}`}>
              夜宵: {snackPlaced ? '已放客厅茶几 ✨' : '未放置'}
            </span>
          )}
          {'lampDimmed' in session.state && (
            <span className={`chip ${session.state.lampDimmed ? 'amber' : ''}`}>
              暖灯: {session.state.lampDimmed ? '柔光助眠' : '默认亮'}
            </span>
          )}
          {'suwanMood' in session.state && (
            <span className="chip purple">情绪: {moodText}</span>
          )}
          {affection !== undefined && (
            <span className="chip amber">
              <Heart size={10} /> 好感 {String(affection)}
            </span>
          )}
          <span className="chip">场景事件: {sceneEventCount}</span>
          <span className="chip">世界书: {doc.worldbook.filter((w) => w.enabled).length} 条</span>
        </div>
      </section>
    </main>
  );
};
