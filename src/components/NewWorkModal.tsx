import React, { useState } from 'react';
import { FolderPlus, X } from 'lucide-react';

interface NewWorkModalProps {
  onCreate: (title: string, characterName: string) => void;
  onClose: () => void;
}

export const NewWorkModal: React.FC<NewWorkModalProps> = ({ onCreate, onClose }) => {
  const [title, setTitle] = useState('《凌晨两点的便利店奇遇》');
  const [characterName, setCharacterName] = useState('林夏');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onCreate(title.trim(), characterName.trim() || '林夏');
    onClose();
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="新建空白互动作品">
      <form className="modal-dialog" onSubmit={handleSubmit}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700 }}>
            <FolderPlus size={16} color="#a78bfa" />
            <span>新建空白互动作品</span>
          </div>
          <button type="button" className="studio-btn sm" onClick={onClose} aria-label="关闭">
            <X size={14} />
          </button>
        </div>

        <div className="modal-body">
          <div className="entity-sub">
            新建的作品将初始化一个干净的 <code>v1.0</code> 私信页，您可以立即从零开始试玩，并通过左侧检查器或右侧 AI 助手逐步扩展场景、动作与世界书（原示范作品《我的合租室友是主播》保持完整保留，随时可切回）。
          </div>

          <div className="form-field">
            <label className="form-label">作品标题</label>
            <input
              className="form-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </div>

          <div className="form-field">
            <label className="form-label">主角名称</label>
            <input
              className="form-input"
              value={characterName}
              onChange={(e) => setCharacterName(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="studio-btn" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="studio-btn primary">
            创建并开始编辑
          </button>
        </div>
      </form>
    </div>
  );
};
