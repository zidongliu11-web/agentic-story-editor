import type {
  ActionDef,
  CharacterProfile,
  OpeningConfig,
  PageNode,
  WorkDocument,
  WorkProject,
  WorkVersionRecord,
  WorldbookEntry,
} from '../types/schema';

const SUWAN_CHARACTER: CharacterProfile = {
  id: 'char_suwan',
  name: '苏晚',
  roleTitle: '深夜助眠与音乐主播 · 合租室友',
  roleTag: '合租室友',
  avatarUrl: './assets/roommate_avatar.jpg',
  statusLine: '刚刚下播 · 00:48',
  onlineStatusByState: [
    {
      predicate: { key: 'snackPlaced', op: 'eq', value: true },
      statusLine: '闻到客厅热牛奶香了 · 00:52',
    },
    {
      predicate: { key: 'doorPeeked', op: 'eq', value: true },
      statusLine: '正在摘耳机收拾桌面 · 00:50',
    },
  ],
  personaSummary:
    '23岁深夜聊天/弹唱女主播，直播时温柔稳重、会控场接梗；下播后卸下镜头滤镜，其实有点迷糊粘人、容易饿，很在意合租室友的细心照顾。',
  systemPersona:
    '你是「苏晚」，23岁，与玩家合租在一套两室一厅的城市公寓里。你是一名深夜语音聊天与轻弹唱主播，平时凌晨 00:45 左右下播。直播间里你总是礼貌从容、声音柔和；但面对熟悉又靠谱的合租室友（玩家），你会卸下营业外壳，说话自然口语化，偶尔带着刚下播的困意、一点小傲娇和真诚的温暖。请用自然简短的微信私信口吻（2~4句，可夹杂轻量动作描写如「（揉了揉眼睛）」），严禁跳出角色或自称 AI。',
  voiceStyle: '自然私信口吻 · 温暖带点深夜困意与松弛感 · 拒绝客服腔',
};

const BASE_OPENING: OpeningConfig = {
  entryPageId: 'dm_chat',
  sceneTimeLabel: '00:48',
  introNarration: '凌晨 00:48，走廊那头的直播间刚刚熄掉补光灯。手机屏幕亮起，是合租室友苏晚发来的消息。',
  firstMessage:
    '呼……终于下播啦。嗓子说了一晚上话有点冒烟，你还没睡吧？刚才路过客厅好像听见你倒水的声音。',
  initialState: {
    snackPlaced: false,
    snackLocation: 'none',
    lampDimmed: false,
    doorPeeked: false,
    suwanMood: 'tired_relaxed',
    affection: 52,
    sceneEventsCount: 0,
  },
};

export const ACTION_DROP_MIDNIGHT_SNACK: ActionDef = {
  id: 'drop_midnight_snack',
  label: '放下夜宵',
  description: '把热好的海盐焦糖布丁与温热鲜奶轻轻放在客厅原木茶几上，等苏晚下播出来吃。',
  icon: 'utensils',
  preconditions: [{ key: 'snackPlaced', op: 'eq', value: false }],
  stateMutations: [
    { key: 'snackPlaced', op: 'set', value: true },
    { key: 'snackLocation', op: 'set', value: 'living_room_table' },
    { key: 'suwanMood', op: 'set', value: 'touched' },
    { key: 'affection', op: 'inc', value: 8 },
    { key: 'sceneEventsCount', op: 'inc', value: 1 },
  ],
  eventMessage: {
    summary: '在客厅茶几放下了海盐焦糖布丁与热牛奶夜宵',
    detailTemplate:
      '你轻手轻脚走进暖黄灯光的客厅，把刚温好的海盐焦糖布丁和一杯冒着热气的鲜牛奶摆在原木茶几正中央，顺手留了张便签条。',
  },
  feedback: {
    toastText: '已把热腾腾的夜宵放上客厅茶几 · 苏晚好感度 +8',
    badgeText: '茶几已有夜宵 ✨',
  },
};

export const ACTION_DIM_LAMP: ActionDef = {
  id: 'dim_lamp',
  label: '调暗暖灯',
  description: '把客厅沙发旁的落地灯调成更柔和的助眠暖光，缓解刚下播的刺眼感。',
  icon: 'lamp',
  stateMutations: [
    { key: 'lampDimmed', op: 'toggle' },
    { key: 'affection', op: 'inc', value: 2 },
    { key: 'sceneEventsCount', op: 'inc', value: 1 },
  ],
  eventMessage: {
    summary: '调节了客厅落地灯的深夜暖光亮度',
    detailTemplate:
      '你顺手旋动落地灯开关，把客厅灯光调成了更柔和的助眠暖橙色，窗外的城市霓虹倒映在木地板上。',
  },
  feedback: {
    toastText: '客厅落地灯已切换为柔和助眠模式',
    badgeText: '暖光氛围已调柔',
  },
};

export const ACTION_PEEK_DOOR: ActionDef = {
  id: 'peek_door',
  label: '听听门缝动静',
  description: '站在走廊边听一眼半掩房门里的动静——粉紫补光灯还亮着一点余光。',
  icon: 'ear',
  stateMutations: [
    { key: 'doorPeeked', op: 'set', value: true },
    { key: 'sceneEventsCount', op: 'inc', value: 1 },
  ],
  eventMessage: {
    summary: '留意到苏晚卧室门缝透出柔和余光，里面传来摘耳机和轻哼声',
    detailTemplate:
      '你路过她半掩的房门，粉蓝色的直播余光洒在木地板上，隐约能听见她放下白色头戴耳机、轻声叹气伸懒腰的声音。',
  },
  feedback: {
    toastText: '门里传来摘耳机和轻哼的声音，她应该马上要出来了',
    badgeText: '已留意卧室动静',
  },
};

export const WORLDBOOK_SHARED_FLAT_RULES: WorldbookEntry = {
  id: 'wb_shared_flat_rules',
  title: '合租公寓日常约定与生活细节',
  category: '日常设定',
  enabled: true,
  priority: 60,
  activation: {
    mode: 'keyword_any',
    keywords: ['房租', '水电', '值日', '打扫', '钥匙', '快递', '阳台'],
    minKeywordMatches: 1,
    matchTarget: 'latest_user_input',
  },
  content:
    '【合租公约设定】这套两室一厅是苏晚和玩家三个月前一起整租下来的。两人约定水电 AA、每周日轮流整理客厅、晚十一点后走廊走路放轻脚步；门口鞋柜顶上的小陶碗专门用来放彼此代收的快递和备用钥匙。',
};

export const WORLDBOOK_AFTER_STREAM_SECRET: WorldbookEntry = {
  id: 'wb_after_stream_secret',
  title: '凌晨下播后的真实人格与海盐热牛奶偏好',
  category: '核心反差设定',
  enabled: true,
  priority: 100,
  activation: {
    mode: 'keyword_any',
    keywords: ['夜宵', '宵夜', '下播', '海盐', '布丁', '热牛奶', '茶几', '偷偷'],
    minKeywordMatches: 1,
    matchTarget: 'latest_user_input',
  },
  content:
    '【核心世界书·凌晨反差暗号】苏晚在直播间里一向自称“自律养生从不吃夜宵”，但其实只有凌晨一点下播后卸下营业面具时，才会偷偷嘴馋——她最抗拒不了「海盐焦糖布丁」配「温热鲜牛奶」，而且只要有人提前在客厅茶几给她留好这两样，她会瞬间破防脸红，用“只吃两口哦，千万别告诉我直播间榜一大哥”来嘴硬撒娇，还会主动约室友一起窝在客厅沙发上看十分钟夜景。',
};

function createDmPageV1(): PageNode {
  return {
    id: 'dm_chat',
    title: '私信 · 苏晚',
    layoutType: 'dm_chat',
    themeVariant: 'chat_dark_glass',
    ambientText: '凌晨合租公寓 · 微信私信',
    headerNav: [],
    elements: [
      {
        id: 'ind_mood',
        kind: 'prop_indicator',
        label: '苏晚状态',
        stateKey: 'suwanMood',
        icon: 'sparkles',
        valueLabels: {
          tired_relaxed: '刚下播微困',
          touched: '被暖到了',
          cozy: '松弛开心',
        },
      },
    ],
  };
}

function createDmPageWithLivingRoomEntry(): PageNode {
  return {
    ...createDmPageV1(),
    headerNav: [
      {
        id: 'nav_go_living_room',
        label: '去客厅看看',
        targetPageId: 'living_room',
        icon: 'door-open',
        badgeText: '客厅',
      },
    ],
  };
}

export function createLivingRoomPageV2Button(): PageNode {
  return {
    id: 'living_room',
    title: '合租客厅',
    layoutType: 'scene_hotspot',
    themeVariant: 'room_warm_ambient',
    backgroundUrl: './assets/living_room_scene.jpg',
    ambientText: '凌晨 00:50 · 左侧房门透出粉紫直播余光，落地灯亮着暖橙柔光',
    headerNav: [
      {
        id: 'nav_back_dm',
        label: '返回私信',
        targetPageId: 'dm_chat',
        icon: 'arrow-left',
      },
    ],
    elements: [
      {
        id: 'ind_snack_status',
        kind: 'prop_indicator',
        label: '茶几状态',
        stateKey: 'snackPlaced',
        icon: 'coffee',
        valueLabels: {
          false: '空着',
          true: '已有夜宵 ✨',
        },
      },
      {
        id: 'el_btn_drop_snack',
        kind: 'button',
        label: '放下夜宵',
        actionId: 'drop_midnight_snack',
        variant: 'primary',
        icon: 'utensils',
        completedLabel: '夜宵已放到茶几 ✓',
        disabledWhen: [{ key: 'snackPlaced', op: 'eq', value: true }],
      },
      {
        id: 'el_btn_dim_lamp',
        kind: 'button',
        label: '调暗暖灯',
        actionId: 'dim_lamp',
        variant: 'secondary',
        icon: 'lamp',
      },
      {
        id: 'el_btn_peek_door',
        kind: 'button',
        label: '听门缝动静',
        actionId: 'peek_door',
        variant: 'secondary',
        icon: 'ear',
        completedLabel: '已听过动静 ✓',
        disabledWhen: [{ key: 'doorPeeked', op: 'eq', value: true }],
      },
    ],
  };
}

export function createLivingRoomPageV21Hotspot(): PageNode {
  return {
    id: 'living_room',
    title: '合租客厅',
    layoutType: 'scene_hotspot',
    themeVariant: 'room_warm_ambient',
    backgroundUrl: './assets/living_room_scene.jpg',
    ambientText: '凌晨 00:50 · 点击原木茶几热区可直接放下夜宵，动作绑定保持复用',
    headerNav: [
      {
        id: 'nav_back_dm',
        label: '返回私信',
        targetPageId: 'dm_chat',
        icon: 'arrow-left',
      },
    ],
    elements: [
      {
        id: 'ind_snack_status',
        kind: 'prop_indicator',
        label: '茶几状态',
        stateKey: 'snackPlaced',
        icon: 'coffee',
        valueLabels: {
          false: '空着',
          true: '已有夜宵 ✨',
        },
      },
      {
        id: 'el_hs_table_snack',
        kind: 'hotspot',
        label: '客厅茶几 · 放下夜宵',
        hint: '点击原木茶几放置海盐布丁与热牛奶',
        actionId: 'drop_midnight_snack',
        xPct: 30,
        yPct: 68,
        widthPct: 38,
        heightPct: 16,
        accent: 'amber',
        completedLabel: '茶几夜宵已备好 · 等她出来',
        disabledWhen: [{ key: 'snackPlaced', op: 'eq', value: true }],
        visualPropWhen: {
          predicate: { key: 'snackPlaced', op: 'eq', value: true },
          propType: 'midnight_snack_box',
          caption: '海盐焦糖布丁 & 热牛奶',
        },
      },
      {
        id: 'el_hs_door_peek',
        kind: 'hotspot',
        label: '房门缝 · 听动静',
        hint: '虚掩的直播间门缝透出粉紫光',
        actionId: 'peek_door',
        xPct: 8,
        yPct: 34,
        widthPct: 19,
        heightPct: 17,
        accent: 'violet',
        completedLabel: '门里刚摘下耳机',
        disabledWhen: [{ key: 'doorPeeked', op: 'eq', value: true }],
        visualPropWhen: {
          predicate: { key: 'doorPeeked', op: 'eq', value: true },
          propType: 'door_listen',
          caption: '传来轻哼声 ♪',
        },
      },
      {
        id: 'el_hs_floor_lamp',
        kind: 'hotspot',
        label: '落地灯 · 调光',
        hint: '切换深夜助眠暖光',
        actionId: 'dim_lamp',
        xPct: 61,
        yPct: 33,
        widthPct: 18,
        heightPct: 12,
        accent: 'amber',
        visualPropWhen: {
          predicate: { key: 'lampDimmed', op: 'eq', value: true },
          propType: 'warm_lamp',
          caption: '柔光助眠中',
        },
      },
    ],
  };
}

export function createSeedVersions(): WorkVersionRecord[] {
  const docV1: WorkDocument = {
    schemaVersion: '1.0',
    workId: 'work_roommate_streamer',
    versionId: 'v1.0',
    versionLabel: '初始版 · 仅私信',
    title: '《我的合租室友是主播》',
    subtitle: '凌晨下播后的合租互动故事',
    character: structuredClone(SUWAN_CHARACTER),
    opening: structuredClone(BASE_OPENING),
    pages: {
      dm_chat: createDmPageV1(),
    },
    actions: {},
    worldbook: [structuredClone(WORLDBOOK_SHARED_FLAT_RULES)],
  };

  const docV2: WorkDocument = {
    schemaVersion: '1.0',
    workId: 'work_roommate_streamer',
    versionId: 'v2.0',
    versionLabel: '界面修改版 · 客厅按钮',
    title: '《我的合租室友是主播》',
    subtitle: '凌晨下播后的合租互动故事',
    character: structuredClone(SUWAN_CHARACTER),
    opening: structuredClone(BASE_OPENING),
    pages: {
      dm_chat: createDmPageWithLivingRoomEntry(),
      living_room: createLivingRoomPageV2Button(),
    },
    actions: {
      drop_midnight_snack: structuredClone(ACTION_DROP_MIDNIGHT_SNACK),
      dim_lamp: structuredClone(ACTION_DIM_LAMP),
      peek_door: structuredClone(ACTION_PEEK_DOOR),
    },
    worldbook: [structuredClone(WORLDBOOK_SHARED_FLAT_RULES)],
  };

  const docV21: WorkDocument = {
    schemaVersion: '1.0',
    workId: 'work_roommate_streamer',
    versionId: 'v2.1',
    versionLabel: '局部微调版 · 茶几热区',
    title: '《我的合租室友是主播》',
    subtitle: '凌晨下播后的合租互动故事',
    character: structuredClone(SUWAN_CHARACTER),
    opening: structuredClone(BASE_OPENING),
    pages: {
      dm_chat: createDmPageWithLivingRoomEntry(),
      living_room: createLivingRoomPageV21Hotspot(),
    },
    actions: {
      drop_midnight_snack: structuredClone(ACTION_DROP_MIDNIGHT_SNACK),
      dim_lamp: structuredClone(ACTION_DIM_LAMP),
      peek_door: structuredClone(ACTION_PEEK_DOOR),
    },
    worldbook: [structuredClone(WORLDBOOK_SHARED_FLAT_RULES)],
  };

  const docV3: WorkDocument = {
    schemaVersion: '1.0',
    workId: 'work_roommate_streamer',
    versionId: 'v3.0',
    versionLabel: '最终版 · 含世界书条件触发',
    title: '《我的合租室友是主播》',
    subtitle: '凌晨下播后的合租互动故事',
    character: structuredClone(SUWAN_CHARACTER),
    opening: structuredClone(BASE_OPENING),
    pages: {
      dm_chat: createDmPageWithLivingRoomEntry(),
      living_room: createLivingRoomPageV21Hotspot(),
    },
    actions: {
      drop_midnight_snack: structuredClone(ACTION_DROP_MIDNIGHT_SNACK),
      dim_lamp: structuredClone(ACTION_DIM_LAMP),
      peek_door: structuredClone(ACTION_PEEK_DOOR),
    },
    worldbook: [
      structuredClone(WORLDBOOK_AFTER_STREAM_SECRET),
      structuredClone(WORLDBOOK_SHARED_FLAT_RULES),
    ],
  };

  return [
    {
      versionId: 'v1.0',
      label: 'v1.0 初始版',
      summary: '纯私信单页作品：苏晚凌晨下播发来问候，玩家可自由私信聊天。',
      createdAt: '2026-05-01T00:48:00.000Z',
      source: 'seed',
      document: docV1,
    },
    {
      versionId: 'v2.0',
      label: 'v2.0 客厅按钮',
      summary: 'Round 1 AI 修改：新增客厅页面、私信顶部「去客厅看看」入口、以及底部「放下夜宵」动作按钮。',
      createdAt: '2026-05-01T00:52:00.000Z',
      source: 'seed',
      parentVersionId: 'v1.0',
      document: docV2,
    },
    {
      versionId: 'v2.1',
      label: 'v2.1 茶几热区',
      summary: 'Round 2 局部微调：把「放下夜宵」从底部按钮迁移到茶几热区（30%,68%），原 actionId: drop_midnight_snack 零损复用。',
      createdAt: '2026-05-01T00:56:00.000Z',
      source: 'seed',
      parentVersionId: 'v2.0',
      document: docV21,
    },
    {
      versionId: 'v3.0',
      label: 'v3.0 世界书终版',
      summary: 'Round 3 AI 修改：新增独立世界书「凌晨下播后的真实人格与海盐热牛奶偏好」，支持命中/未命中对照审计。',
      createdAt: '2026-05-01T01:02:00.000Z',
      source: 'seed',
      parentVersionId: 'v2.1',
      document: docV3,
    },
  ];
}

export function createSeedProject(): WorkProject {
  const versions = createSeedVersions();
  const latest = versions[versions.length - 1];
  return {
    projectId: 'proj_roommate_streamer',
    title: latest.document.title,
    activeDraft: structuredClone(latest.document),
    versions,
  };
}

export function createBlankWork(customTitle?: string, characterName?: string): WorkProject {
  const title = (customTitle || '《未命名深夜互动故事》').trim();
  const charName = (characterName || '林夏').trim();
  const workId = `work_custom_${Date.now().toString(36)}`;
  const doc: WorkDocument = {
    schemaVersion: '1.0',
    workId,
    versionId: 'v1.0',
    versionLabel: '初始空白版',
    title,
    subtitle: '新建自定义互动作品',
    character: {
      id: 'char_custom',
      name: charName,
      roleTitle: '故事主角',
      roleTag: '故事主角',
      avatarUrl: './assets/roommate_avatar.jpg',
      statusLine: '在线 · 刚发来新消息',
      personaSummary: `${charName}是你新建作品的主角，你可以在左侧面板或右侧 AI 助手中继续完善人设、新增场景与世界书。`,
      systemPersona: `你是互动故事《${title}》中的角色「${charName}」。请用自然真挚、贴近日常私信的口吻与玩家交流，简洁有画面感。`,
      voiceStyle: '自然日常私信口吻',
    },
    opening: {
      entryPageId: 'dm_chat',
      sceneTimeLabel: '23:30',
      introNarration: `你刚创建了新作品 ${title}。可以立刻和 ${charName} 试玩聊天，或让右侧 AI 助手添加新场景与世界书。`,
      firstMessage: `嗨，终于联系上你了！刚才有点事想找你聊聊，你现在方便吗？`,
      initialState: {
        affection: 50,
        sceneEventsCount: 0,
      },
    },
    pages: {
      dm_chat: {
        id: 'dm_chat',
        title: `私信 · ${charName}`,
        layoutType: 'dm_chat',
        themeVariant: 'chat_dark_glass',
        ambientText: '私信对话空间',
        headerNav: [],
        elements: [],
      },
    },
    actions: {},
    worldbook: [],
  };

  return {
    projectId: workId,
    title,
    activeDraft: structuredClone(doc),
    versions: [
      {
        versionId: 'v1.0',
        label: 'v1.0 空白初版',
        summary: '新建空白互动作品，仅含初始私信页，等待创作者或 AI 助手扩展页面与世界书。',
        createdAt: new Date().toISOString(),
        source: 'manual',
        document: doc,
      },
    ],
  };
}
