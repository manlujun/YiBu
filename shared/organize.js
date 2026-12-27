/*
 * 一键智能整理：纯本机关键词规则，不联网、不上传。
 * 主进程与渲染进程共用（UMD）。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.YiBuOrganize = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DEFAULT_CATEGORY = '其他';

  const RULES = [
    {
      name: '工作',
      keywords: [
        '会议', '开会', '例会', '汇报', '邮件', '客户', '项目', '方案', '文档', '报告', '合同', '加班',
        '同事', '老板', '领导', '周报', '日报', '复盘', '需求', '上线', '发布', '评审', '答辩', '面试',
        '简历', '工作', '办公', '报销单', 'PPT', 'ppt', '对接', '排期', '验收', '测试', '代码', '需求评审',
      ],
    },
    {
      name: '学习',
      keywords: [
        '学习', '英语', '单词', '口语', '阅读', '看书', '读书', '课程', '练习', '复习', '考试', '笔记',
        '编程', '刷题', '论文', '作业', '听课', '网课', '背诵', '听力', '写作', '考研', '考证', '书',
      ],
    },
    {
      name: '健康',
      keywords: [
        '跑步', '健身', '锻炼', '运动', '喝水', '早睡', '早起', '拉伸', '游泳', '瑜伽', '医院', '体检',
        '吃药', '牙医', '看牙', '睡眠', '体重', '散步', '健康', '篮球', '羽毛球', '骑行', '冥想',
      ],
    },
    {
      name: '出行',
      keywords: [
        '旅行', '旅游', '机票', '酒店', '车票', '高铁', '火车', '出差', '行程', '证件', '身份证', '充电器',
        '行李', '收拾', '出发', '接机', '送站', '导航', '自驾', '护照', '签证',
      ],
    },
    {
      name: '生活',
      keywords: [
        '买菜', '做饭', '吃饭', '快递', '购物', '超市', '打扫', '洗衣', '缴费', '水电', '物业', '理发',
        '浇花', '绿植', '宠物', '猫粮', '狗粮', '垃圾', '维修', '房租', '搬', '日常', '家务', '买',
        '牛奶', '水果', '取', '拿', '洗车', '保养',
      ],
    },
    {
      name: '财务',
      keywords: [
        '报销', '发票', '工资', '账单', '还款', '预算', '转账', '银行', '理财', '基金', '信用卡', '存款',
        '税', '缴费单', '对账', '记账',
      ],
    },
  ];

  /** 按关键词给单条标题归类，命中不到返回"其他" */
  function suggestCategory(title) {
    const text = String(title || '');
    for (const rule of RULES) {
      for (const kw of rule.keywords) {
        if (text.includes(kw)) return rule.name;
      }
    }
    return DEFAULT_CATEGORY;
  }

  /**
   * 根据当前状态生成整理方案：
   * 返回 { groups: [{ name, existingId, isExisting, itemKeys: [{kind, id, title}] }], total }
   * 只处理未分组且未完成的顶层待办与项目。
   */
  function planOrganize(state) {
    const groups = Array.isArray(state.groups) ? state.groups : [];
    const pending = [];
    for (const t of state.tasks || []) {
      if (!t.completed && !t.groupId) pending.push({ kind: 'task', id: t.id, title: t.title });
    }
    for (const p of state.projects || []) {
      if (!p.completed && !p.groupId) pending.push({ kind: 'project', id: p.id, title: p.title });
    }
    pending.sort((a, b) => String(a.title).localeCompare(String(b.title), 'zh-CN'));

    const map = new Map();
    for (const item of pending) {
      const cat = suggestCategory(item.title);
      if (!map.has(cat)) {
        const existing = groups.find((g) => g.name === cat) || null;
        map.set(cat, {
          name: cat,
          existingId: existing ? existing.id : null,
          isExisting: Boolean(existing),
          itemKeys: [],
        });
      }
      map.get(cat).itemKeys.push(item);
    }
    // 固定分类顺序，最后是"其他"
    const order = RULES.map((r) => r.name).filter((n) => map.has(n));
    if (map.has(DEFAULT_CATEGORY)) order.push(DEFAULT_CATEGORY);
    return {
      groups: order.map((name) => map.get(name)),
      total: pending.length,
    };
  }

  return { suggestCategory, planOrganize, DEFAULT_CATEGORY, RULES };
});
