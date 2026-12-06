import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  DoorOpen,
  Eye,
  Send,
  Sparkles,
} from 'lucide-react';
import { evaluatePredicate } from '../engine/validator';
import type {
  PageNode,
  RuntimeSession,
  WorkDocument,
} from '../types/schema';

interface DmChatViewProps {
  doc: WorkDocument;
  page: PageNode;
  session: RuntimeSession;
  isSending: boolean;
  lastError: string | null;
  onSendMessage: (text: string) => void;
  onNavigate: (targetPageId: string) => void;
  onInspectTurn: (turnId: string) => void;
  onRetryLast: () => void;
  onSwitchSimulator: () => void;
}

export const DmChatView: React.FC<DmChatViewProps> = ({
  doc,
  page,
  session,
  isSending,
  lastError,
  onSendMessage,
  onNavigate,
  onInspectTurn,
  onRetryLast,
  onSwitchSimulator,
}) => {
  const [draftInput, setDraftInput] = useState('');
  const feedEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [session.messages.length, isSending]);

  // Compute reactive status line based on current RuntimeState
  let liveStatusLine = doc.character.statusLine;
  for (const rule of doc.character.onlineStatusByState || []) {
    if (evaluatePredicate(rule.predicate, session.state)) {
      liveStatusLine = rule.statusLine;
      break;
    }
  }

  const hasAfterStreamWb = doc.worldbook.some(
    (w) => w.id === 'wb_after_stream_secret' && w.enabled,
  );

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleaned = draftInput.trim();
    if (!cleaned || isSending) return;
    setDraftInput('');
    onSendMessage(cleaned);
  };

  return (
    <div className="dm-container">
      <div className="dm-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
          <div className="dm-avatar-wrap">
            <img
              className="dm-avatar"
              src={doc.character.avatarUrl}
              alt={doc.character.name}
            />
            <span className="dm-online-dot" aria-label="在线" />
          </div>
          <div className="dm-profile-col">
            <div className="dm-char-name">
              <span>{doc.character.name}</span>
              <span className="dm-live-pill">
                {doc.character.roleTag || doc.character.roleTitle.split('·')[0].trim()}
              </span>
            </div>
            <div className="dm-char-status tabular">{liveStatusLine}</div>
          </div>
        </div>

        {(page.headerNav || []).length > 0 && (
          <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
            {(page.headerNav || []).map((nav) => (
              <button
                key={nav.id}
                type="button"
                className="dm-nav-cta"
                onClick={() => onNavigate(nav.targetPageId)}
              >
                <DoorOpen size={12} />
                <span>{nav.label}</span>
                <ArrowRight size={11} />
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="dm-feed" role="log" aria-live="polite">
        {session.messages.map((msg) => {
          if (msg.role === 'narration') {
            return (
              <div key={msg.id} className="dm-narration">
                {msg.content}
              </div>
            );
          }

          if (msg.role === 'scene_event') {
            return (
              <div key={msg.id} className="dm-scene-event-card">
                <div className="dm-scene-event-head">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    <Sparkles size={11} />
                    <span>场景动态 · {msg.badgeText || '跨页互动已同步'}</span>
                  </span>
                  <span className="tabular">{msg.timestamp}</span>
                </div>
                <div className="dm-scene-event-body">{msg.content}</div>
              </div>
            );
          }

          const isUser = msg.role === 'user';
          return (
            <div key={msg.id} className={`dm-msg-row ${isUser ? 'user' : 'npc'}`}>
              {!isUser && (
                <img
                  className="dm-msg-avatar"
                  src={doc.character.avatarUrl}
                  alt={doc.character.name}
                />
              )}
              <div className="dm-bubble-col">
                <div className={`dm-bubble ${isUser ? 'user' : 'npc'}`}>{msg.content}</div>
                <div className="dm-msg-meta tabular">
                  <span>{msg.timestamp}</span>
                  {!isUser && msg.turnId && (
                    <button
                      type="button"
                      className="dm-inspect-link"
                      onClick={() => onInspectTurn(msg.turnId!)}
                    >
                      <Eye size={10} style={{ verticalAlign: '-1px', marginRight: '2px' }} />
                      查看本轮上下文
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        {isSending && (
          <div className="dm-msg-row npc">
            <img
              className="dm-msg-avatar"
              src={doc.character.avatarUrl}
              alt={doc.character.name}
            />
            <div className="dm-bubble-col">
              <div className="dm-bubble npc">
                <span className="typing-dots" aria-label={`${doc.character.name}正在输入`}>
                  <span />
                  <span />
                  <span />
                </span>
              </div>
              <div className="dm-msg-meta">{doc.character.name}正在输入…</div>
            </div>
          </div>
        )}
        <div ref={feedEndRef} />
      </div>

      {lastError && (
        <div className="dm-error-banner" role="alert">
          <div>模型调用异常：{lastError}</div>
          <div style={{ display: 'flex', gap: '6px' }}>
            <button type="button" className="studio-btn sm" onClick={onRetryLast}>
              重试发送
            </button>
            <button type="button" className="studio-btn sm warn" onClick={onSwitchSimulator}>
              切换本地模拟器
            </button>
          </div>
        </div>
      )}

      <div className="dm-quick-tests">
        <div className="dm-quick-row">
          {hasAfterStreamWb ? (
            <>
              <button
                type="button"
                className="dm-quick-chip hit"
                disabled={isSending}
                onClick={() =>
                  onSendMessage('刚下播吧？茶几上给你放了海盐热牛奶和布丁夜宵，趁热吃呀')
                }
                title="触发世界书 wb_after_stream_secret（HIT 演示）"
              >
                🎯 世界书命中测试：海盐夜宵
              </button>
              <button
                type="button"
                className="dm-quick-chip miss"
                disabled={isSending}
                onClick={() =>
                  onSendMessage('今晚直播最后那把游戏赢了吗？明天上午天气不错你几点起床？')
                }
                title="不命中世界书关键词（MISS 对照）"
              >
                ⚪ 未命中对照：聊游戏/明天
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="dm-quick-chip"
                disabled={isSending}
                onClick={() =>
                  onSendMessage(
                    session.state.snackPlaced
                      ? '茶几上给你留了点热乎夜宵，刚下播快出来吃吧'
                      : '还没睡呢，听见你刚下播，今晚播得累不累？',
                  )
                }
              >
                💬 {session.state.snackPlaced ? '告诉她茶几留了夜宵' : '关心她刚下播'}
              </button>
              <button
                type="button"
                className="dm-quick-chip miss"
                disabled={isSending}
                onClick={() => onSendMessage('对了这周日客厅值日我来整理吧，门口有你快递')}
              >
                📋 测试合租日常世界书
              </button>
            </>
          )}
        </div>
      </div>

      <form className="dm-composer" onSubmit={handleSubmit}>
        <input
          type="text"
          className="dm-input"
          placeholder={`发私信给${doc.character.name}…`}
          value={draftInput}
          onChange={(e) => setDraftInput(e.target.value)}
          disabled={isSending}
          aria-label="输入私信内容"
        />
        <button
          type="submit"
          className="dm-send-btn"
          disabled={isSending || !draftInput.trim()}
          aria-label="发送消息"
        >
          <Send size={15} />
        </button>
      </form>
    </div>
  );
};
