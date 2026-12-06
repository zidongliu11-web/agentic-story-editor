export type PageLayoutType = 'dm_chat' | 'scene_hotspot';

export type PageThemeVariant = 'chat_dark_glass' | 'room_warm_ambient';

export type RuntimeValue = string | number | boolean;

export type RuntimeState = Record<string, RuntimeValue>;

export interface StatePredicate {
  key: string;
  op: 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'exists';
  value?: RuntimeValue;
}

export interface CharacterProfile {
  id: string;
  name: string;
  roleTitle: string;
  roleTag?: string;
  avatarUrl: string;
  statusLine: string;
  onlineStatusByState?: {
    predicate: StatePredicate;
    statusLine: string;
  }[];
  personaSummary: string;
  systemPersona: string;
  voiceStyle: string;
}

export interface OpeningConfig {
  entryPageId: string;
  sceneTimeLabel: string;
  introNarration: string;
  firstMessage: string;
  initialState: RuntimeState;
}

export interface PageNavTrigger {
  id: string;
  label: string;
  targetPageId: string;
  icon?: string;
  badgeText?: string;
  highlightWhen?: StatePredicate[];
}

export interface ButtonPageElement {
  id: string;
  kind: 'button';
  label: string;
  actionId: string;
  variant?: 'primary' | 'secondary';
  icon?: string;
  completedLabel?: string;
  visibleWhen?: StatePredicate[];
  disabledWhen?: StatePredicate[];
}

export interface HotspotVisualProp {
  predicate: StatePredicate;
  propType: 'midnight_snack_box' | 'warm_lamp' | 'door_listen' | 'custom_badge';
  caption: string;
}

export interface HotspotPageElement {
  id: string;
  kind: 'hotspot';
  label: string;
  hint?: string;
  actionId: string;
  xPct: number;
  yPct: number;
  widthPct: number;
  heightPct: number;
  accent?: 'amber' | 'violet' | 'cyan';
  completedLabel?: string;
  visibleWhen?: StatePredicate[];
  disabledWhen?: StatePredicate[];
  visualPropWhen?: HotspotVisualProp;
}

export interface HeaderEntryPageElement {
  id: string;
  kind: 'header_entry';
  label: string;
  targetPageId: string;
  placement?: 'header' | 'dock';
  icon?: string;
  badgeText?: string;
}

export interface PropIndicatorPageElement {
  id: string;
  kind: 'prop_indicator';
  label: string;
  stateKey: string;
  icon?: string;
  valueLabels: Record<string, string>;
}

export type PageElement =
  | ButtonPageElement
  | HotspotPageElement
  | HeaderEntryPageElement
  | PropIndicatorPageElement;

export interface PageNode {
  id: string;
  title: string;
  layoutType: PageLayoutType;
  themeVariant: PageThemeVariant;
  backgroundUrl?: string;
  ambientText?: string;
  headerNav?: PageNavTrigger[];
  elements: PageElement[];
}

export interface StateMutation {
  key: string;
  op: 'set' | 'inc' | 'toggle';
  value?: RuntimeValue;
}

export interface ActionDef {
  id: string;
  label: string;
  description: string;
  icon?: string;
  preconditions?: StatePredicate[];
  stateMutations: StateMutation[];
  eventMessage: {
    summary: string;
    detailTemplate: string;
  };
  feedback: {
    toastText: string;
    badgeText?: string;
    navigateToPageId?: string;
  };
}

export interface WorldbookActivation {
  mode: 'keyword_any' | 'keyword_and_state' | 'always';
  keywords: string[];
  minKeywordMatches: number;
  matchTarget: 'latest_user_input' | 'latest_user_and_events';
  statePredicates?: StatePredicate[];
  pageScope?: string[];
}

export interface WorldbookEntry {
  id: string;
  title: string;
  category?: string;
  enabled: boolean;
  priority: number;
  activation: WorldbookActivation;
  content: string;
}

export interface WorkDocument {
  schemaVersion: '1.0';
  workId: string;
  versionId: string;
  versionLabel: string;
  title: string;
  subtitle?: string;
  character: CharacterProfile;
  opening: OpeningConfig;
  pages: Record<string, PageNode>;
  actions: Record<string, ActionDef>;
  worldbook: WorldbookEntry[];
}

export interface WorkVersionRecord {
  versionId: string;
  label: string;
  summary: string;
  createdAt: string;
  source: 'seed' | 'agent' | 'manual' | 'import';
  parentVersionId?: string;
  document: WorkDocument;
}

export interface WorkProject {
  projectId: string;
  title: string;
  activeDraft: WorkDocument;
  versions: WorkVersionRecord[];
}

/* ==================== Agent Patch & Validation Contracts ==================== */

export const ALLOWED_PATCH_ROOTS = [
  'character',
  'opening',
  'pages',
  'actions',
  'worldbook',
] as const;

export type AllowedPatchRoot = (typeof ALLOWED_PATCH_ROOTS)[number];

export type PatchOpType =
  | 'upsert_page'
  | 'patch_page_nav'
  | 'upsert_page_element'
  | 'replace_page_element'
  | 'remove_page_element'
  | 'upsert_action'
  | 'upsert_worldbook'
  | 'remove_worldbook'
  | 'update_character'
  | 'update_opening'
  | 'raw_set';

export interface PatchOpBase {
  opId: string;
  root: string;
  path: string;
  description: string;
}

export type PatchOp =
  | (PatchOpBase & {
      type: 'upsert_page';
      page: PageNode;
    })
  | (PatchOpBase & {
      type: 'patch_page_nav';
      pageId: string;
      headerNav: PageNavTrigger[];
    })
  | (PatchOpBase & {
      type: 'upsert_page_element';
      pageId: string;
      element: PageElement;
    })
  | (PatchOpBase & {
      type: 'replace_page_element';
      pageId: string;
      targetElementId: string;
      element: PageElement;
    })
  | (PatchOpBase & {
      type: 'remove_page_element';
      pageId: string;
      targetElementId: string;
    })
  | (PatchOpBase & {
      type: 'upsert_action';
      action: ActionDef;
    })
  | (PatchOpBase & {
      type: 'upsert_worldbook';
      entry: WorldbookEntry;
    })
  | (PatchOpBase & {
      type: 'remove_worldbook';
      entryId: string;
    })
  | (PatchOpBase & {
      type: 'update_character';
      patch: Partial<CharacterProfile>;
    })
  | (PatchOpBase & {
      type: 'update_opening';
      patch: Partial<OpeningConfig>;
    })
  | (PatchOpBase & {
      type: 'raw_set';
      value: unknown;
    });

export interface TargetLocation {
  path: string;
  entityKind: 'character' | 'opening' | 'page' | 'element' | 'action' | 'worldbook' | 'forbidden';
  entityId: string;
  label: string;
  reason: string;
}

export type ValidationErrorCode =
  | 'STALE_BASE_VERSION'
  | 'DISALLOWED_ROOT'
  | 'DANGLING_ACTION_REF'
  | 'DANGLING_PAGE_REF'
  | 'SCHEMA_INVALID'
  | 'INVALID_COORDS';

export interface ValidationIssue {
  code: ValidationErrorCode;
  gate: 'optimistic_lock' | 'patch_scope' | 'ref_integrity' | 'schema_and_coords';
  path: string;
  message: string;
  suggestion: string;
  opId?: string;
}

export interface ValidationGateStatus {
  id: 'optimistic_lock' | 'patch_scope' | 'ref_integrity' | 'schema_and_coords';
  label: string;
  passed: boolean;
  detail: string;
}

export interface ValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
  gates: ValidationGateStatus[];
}

export type ProposalRecoveryStrategy = 'rebind_action' | 'rebase_latest_draft';

export interface PatchProposal {
  proposalId: string;
  createdAt: string;
  instruction: string;
  baseVersionId: string;
  targetVersionLabel: string;
  summary: string;
  plannerMode: 'llm' | 'built_in_planner';
  modelName?: string;
  locatedTargets: TargetLocation[];
  ops: PatchOp[];
  recoveryHint?: {
    strategy: ProposalRecoveryStrategy;
    buttonLabel: string;
    description: string;
  };
}

/* ==================== Player Runtime & Context Audit Contracts ==================== */

export interface ConversationMessage {
  id: string;
  role: 'user' | 'assistant' | 'scene_event' | 'narration';
  content: string;
  timestamp: string;
  pageId: string;
  actionId?: string;
  turnId?: string;
  badgeText?: string;
}

export interface WorldbookEvalDetail {
  entryId: string;
  title: string;
  priority: number;
  enabled: boolean;
  hit: boolean;
  mode: WorldbookActivation['mode'];
  matchedKeywords: string[];
  requiredKeywords: string[];
  minKeywordMatches: number;
  stateCheckPassed: boolean;
  stateDetails: string[];
  pageScopePassed: boolean;
  reason: string;
  injectedContent?: string;
}

export interface OpenAIMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export type LlmProviderMode = 'server_env' | 'byok_proxy' | 'byok_direct' | 'simulator';

export interface TurnContextAudit {
  turnId: string;
  timestamp: string;
  boundVersionId: string;
  pageId: string;
  userInput: string;
  runtimeStateSnapshot: RuntimeState;
  recentSceneEvents: string[];
  worldbookEvaluations: WorldbookEvalDetail[];
  matchedWorldbookIds: string[];
  skippedWorldbookIds: string[];
  systemPrompt: string;
  openaiMessagesPayload: OpenAIMessage[];
  providerMode: LlmProviderMode;
  modelName: string;
  latencyMs: number;
  assistantReply?: string;
  errorMessage?: string;
}

export interface RuntimeSession {
  sessionId: string;
  boundVersionId: string;
  currentPageId: string;
  state: RuntimeState;
  triggeredActionIds: string[];
  messages: ConversationMessage[];
  audits: TurnContextAudit[];
}

export interface LlmConfig {
  mode: 'auto' | 'byok' | 'simulator';
  baseUrl: string;
  model: string;
  apiKey: string;
}

export interface ServerHealthInfo {
  reachable: boolean;
  hasServerKey: boolean;
  defaultModel: string;
  baseUrl: string;
}
