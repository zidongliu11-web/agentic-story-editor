import React, { useRef } from 'react';
import {
  Cpu,
  Download,
  FolderPlus,
  RotateCcw,
  Sparkles,
  Upload,
} from 'lucide-react';
import type {
  LlmProviderMode,
  WorkProject,
} from '../types/schema';

interface TopBarProps {
  projects: WorkProject[];
  activeProjectId: string;
  activeVersionId: string;
  providerMode: LlmProviderMode;
  modelName: string;
  onSelectProject: (projectId: string) => void;
  onOpenNewWork: () => void;
  onSelectVersion: (versionId: string) => void;
  onOpenModelSettings: () => void;
  onExportJson: () => void;
  onImportJson: (rawText: string) => void;
  onResetDefaults: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  projects,
  activeProjectId,
  activeVersionId,
  providerMode,
  modelName,
  onSelectProject,
  onOpenNewWork,
  onSelectVersion,
  onOpenModelSettings,
  onExportJson,
  onImportJson,
  onResetDefaults,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeProject = projects.find((p) => p.projectId === activeProjectId) || projects[0];
  const isRealLlm = providerMode !== 'simulator';

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onImportJson(reader.result);
      }
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  return (
    <header className="topbar">
      <div className="topbar-left">
        <div className="brand-mark">
          <div className="brand-logo-orb" aria-hidden="true">
            <Sparkles size={15} />
          </div>
          <div className="brand-title-col">
            <span className="brand-name">PeachCraft Studio</span>
            <span className="brand-sub">Agentic 作品编辑器</span>
          </div>
        </div>

        <select
          className="work-select"
          aria-label="切换作品"
          value={activeProjectId}
          onChange={(e) => onSelectProject(e.target.value)}
        >
          {projects.map((proj) => (
            <option key={proj.projectId} value={proj.projectId}>
              {proj.title}
            </option>
          ))}
        </select>

        <button
          type="button"
          className="studio-btn sm"
          onClick={onOpenNewWork}
          title="新建空白互动作品"
        >
          <FolderPlus size={13} />
          <span>新建作品</span>
        </button>
      </div>

      <nav className="topbar-center" aria-label="作品不可变版本切换">
        <div className="version-pills">
          {activeProject.versions.map((ver) => {
            const active = ver.versionId === activeVersionId;
            return (
              <button
                key={ver.versionId}
                type="button"
                className={`version-pill ${active ? 'active' : ''}`}
                onClick={() => onSelectVersion(ver.versionId)}
                title={ver.summary}
              >
                <span className="version-pill-tag tabular">{ver.versionId}</span>
                <span>{ver.label.replace(new RegExp(`^${ver.versionId}\\s*`), '')}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <div className="topbar-right">
        <button
          type="button"
          className={`provider-pill ${isRealLlm ? 'real' : 'simulator'}`}
          onClick={onOpenModelSettings}
          title={
            isRealLlm
              ? `当前真实模型：${modelName}（点击修改配置）`
              : '点击配置 OpenAI 兼容模型接口或切换本地模拟器'
          }
        >
          <span className="status-dot" style={{ flexShrink: 0 }} />
          <Cpu size={13} style={{ flexShrink: 0 }} />
          <span className="provider-pill-label">
            {isRealLlm ? `真实模型 · ${modelName}` : '本地确定性模拟器'}
          </span>
        </button>

        <button
          type="button"
          className="studio-btn sm"
          onClick={onExportJson}
          title="导出当前作品 JSON"
        >
          <Download size={13} />
          <span>导出</span>
        </button>

        <button
          type="button"
          className="studio-btn sm"
          onClick={() => fileInputRef.current?.click()}
          title="导入作品 JSON 并执行 Schema 校验"
        >
          <Upload size={13} />
          <span>导入</span>
        </button>

        <button
          type="button"
          className="studio-btn sm"
          onClick={onResetDefaults}
          title="清除本地缓存并恢复默认示范作品与预置版本"
          aria-label="重置默认示范作品"
        >
          <RotateCcw size={12} />
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          style={{ display: 'none' }}
          onChange={handleFileChange}
        />
      </div>
    </header>
  );
};
