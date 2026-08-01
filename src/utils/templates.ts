import { Diagram, FlowNode, FlowLine } from '@/types';

const nanoid = () => Math.random().toString(36).substr(2, 9);

function createNode(partial: Partial<FlowNode>): FlowNode {
  return {
    id: nanoid(),
    type: 'rectangle',
    x: 0,
    y: 0,
    width: 140,
    height: 60,
    text: '',
    fontSize: 14,
    bgColor: '#ffffff',
    borderColor: '#1e40af',
    borderWidth: 2,
    ...partial,
  };
}

function createLine(partial: Partial<FlowLine>): FlowLine {
  return {
    id: nanoid(),
    fromNodeId: '',
    fromAnchor: 'bottom',
    toNodeId: '',
    toAnchor: 'top',
    type: 'polyline',
    arrowStart: 'none',
    arrowEnd: 'solid',
    label: '',
    color: '#1e40af',
    width: 2,
    ...partial,
  };
}

export interface Template {
  id: string;
  name: string;
  description: string;
  diagram: Omit<Diagram, 'id' | 'createdAt' | 'updatedAt'>;
}

export const templates: Template[] = [
  {
    id: 'software-dev',
    name: '软件开发流程',
    description: '经典的瀑布式软件开发流程图',
    diagram: {
      title: '软件开发流程',
      mode: 'flowchart',
      nodes: [],
      lines: [],
      groups: [],
      comments: [],
      versions: [],
    },
  },
  {
    id: 'project-approval',
    name: '项目审批流程',
    description: '企业项目申请审批流程图',
    diagram: {
      title: '项目审批流程',
      mode: 'flowchart',
      nodes: [],
      lines: [],
      groups: [],
      comments: [],
      versions: [],
    },
  },
  {
    id: 'user-registration',
    name: '用户注册流程',
    description: '网站用户注册流程图',
    diagram: {
      title: '用户注册流程',
      mode: 'flowchart',
      nodes: [],
      lines: [],
      groups: [],
      comments: [],
      versions: [],
    },
  },
  {
    id: 'mindmap-example',
    name: '思维导图示例',
    description: '产品规划思维导图模板',
    diagram: {
      title: '产品规划思维导图',
      mode: 'mindmap',
      nodes: [],
      lines: [],
      groups: [],
      comments: [],
      versions: [],
    },
  },
  {
    id: 'org-chart',
    name: '组织架构图',
    description: '公司组织架构图模板',
    diagram: {
      title: '公司组织架构图',
      mode: 'flowchart',
      nodes: [],
      lines: [],
      groups: [],
      comments: [],
      versions: [],
    },
  },
];

export function generateSoftwareDevTemplate(): Diagram {
  const start = createNode({
    type: 'ellipse',
    x: 300,
    y: 50,
    text: '开始',
    bgColor: '#dcfce7',
    borderColor: '#16a34a',
  });

  const requirements = createNode({
    type: 'rectangle',
    x: 300,
    y: 150,
    text: '需求分析',
    bgColor: '#ffffff',
    borderColor: '#1e40af',
  });

  const design = createNode({
    type: 'rectangle',
    x: 300,
    y: 250,
    text: '系统设计',
    bgColor: '#ffffff',
    borderColor: '#1e40af',
  });

  const coding = createNode({
    type: 'rectangle',
    x: 300,
    y: 350,
    text: '编码开发',
    bgColor: '#ffffff',
    borderColor: '#1e40af',
  });

  const review = createNode({
    type: 'diamond',
    x: 300,
    y: 450,
    text: '代码评审',
    bgColor: '#fef3c7',
    borderColor: '#d97706',
  });

  const testing = createNode({
    type: 'parallelogram',
    x: 300,
    y: 550,
    text: '测试验证',
    bgColor: '#dbeafe',
    borderColor: '#2563eb',
  });

  const bug = createNode({
    type: 'diamond',
    x: 550,
    y: 550,
    text: '发现Bug?',
    bgColor: '#fef3c7',
    borderColor: '#d97706',
  });

  const deploy = createNode({
    type: 'rounded-rect',
    x: 300,
    y: 650,
    text: '发布上线',
    bgColor: '#f3e8ff',
    borderColor: '#9333ea',
  });

  const end = createNode({
    type: 'ellipse',
    x: 300,
    y: 750,
    text: '结束',
    bgColor: '#dcfce7',
    borderColor: '#16a34a',
  });

  const nodes = [start, requirements, design, coding, review, testing, bug, deploy, end];

  const lines = [
    createLine({ fromNodeId: start.id, toNodeId: requirements.id }),
    createLine({ fromNodeId: requirements.id, toNodeId: design.id }),
    createLine({ fromNodeId: design.id, toNodeId: coding.id }),
    createLine({ fromNodeId: coding.id, toNodeId: review.id }),
    createLine({ fromNodeId: review.id, toNodeId: testing.id, label: '通过' }),
    createLine({ fromNodeId: review.id, toNodeId: coding.id, fromAnchor: 'left', toAnchor: 'right', type: 'curve', label: '不通过' }),
    createLine({ fromNodeId: testing.id, toNodeId: bug.id }),
    createLine({ fromNodeId: bug.id, toNodeId: deploy.id, label: '否' }),
    createLine({ fromNodeId: bug.id, toNodeId: coding.id, fromAnchor: 'top', toAnchor: 'right', type: 'curve', label: '是' }),
    createLine({ fromNodeId: deploy.id, toNodeId: end.id }),
  ];

  return {
    id: nanoid(),
    title: '软件开发流程',
    mode: 'flowchart',
    nodes,
    lines,
    groups: [],
    comments: [],
    versions: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

export function generateProjectApprovalTemplate(): Diagram {
  const start = createNode({
    type: 'ellipse',
    x: 300,
    y: 50,
    text: '开始',
    bgColor: '#dcfce7',
    borderColor: '#16a34a',
  });

  const apply = createNode({
    type: 'parallelogram',
    x: 300,
    y: 150,
    text: '提交项目申请',
    bgColor: '#dbeafe',
    borderColor: '#2563eb',
  });

  const deptReview = createNode({
    type: 'diamond',
    x: 300,
    y: 250,
    text: '部门审核',
    bgColor: '#fef3c7',
    borderColor: '#d97706',
  });

  const financeReview = createNode({
    type: 'diamond',
    x: 300,
    y: 370,
    text: '财务审核',
    bgColor: '#fef3c7',
    borderColor: '#d97706',
  });

  const bossApproval = createNode({
    type: 'diamond',
    x: 300,
    y: 490,
    text: '总经理审批',
    bgColor: '#fef3c7',
    borderColor: '#d97706',
  });

  const approved = createNode({
    type: 'rounded-rect',
    x: 300,
    y: 600,
    text: '项目立项',
    bgColor: '#f3e8ff',
    borderColor: '#9333ea',
  });

  const rejected = createNode({
    type: 'rectangle',
    x: 550,
    y: 300,
    text: '驳回申请',
    bgColor: '#fee2e2',
    borderColor: '#dc2626',
  });

  const end = createNode({
    type: 'ellipse',
    x: 300,
    y: 700,
    text: '结束',
    bgColor: '#dcfce7',
    borderColor: '#16a34a',
  });

  const nodes = [start, apply, deptReview, financeReview, bossApproval, approved, rejected, end];

  const lines = [
    createLine({ fromNodeId: start.id, toNodeId: apply.id }),
    createLine({ fromNodeId: apply.id, toNodeId: deptReview.id }),
    createLine({ fromNodeId: deptReview.id, toNodeId: financeReview.id, label: '通过' }),
    createLine({ fromNodeId: deptReview.id, toNodeId: rejected.id, fromAnchor: 'right', toAnchor: 'left', label: '不通过' }),
    createLine({ fromNodeId: financeReview.id, toNodeId: bossApproval.id, label: '通过' }),
    createLine({ fromNodeId: financeReview.id, toNodeId: rejected.id, fromAnchor: 'right', toAnchor: 'left', type: 'curve', label: '不通过' }),
    createLine({ fromNodeId: bossApproval.id, toNodeId: approved.id, label: '批准' }),
    createLine({ fromNodeId: bossApproval.id, toNodeId: rejected.id, fromAnchor: 'right', toAnchor: 'left', type: 'curve', label: '否决' }),
    createLine({ fromNodeId: approved.id, toNodeId: end.id }),
    createLine({ fromNodeId: rejected.id, toNodeId: end.id, fromAnchor: 'bottom', toAnchor: 'right', type: 'curve' }),
  ];

  return {
    id: nanoid(),
    title: '项目审批流程',
    mode: 'flowchart',
    nodes,
    lines,
    groups: [],
    comments: [],
    versions: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

export function generateUserRegistrationTemplate(): Diagram {
  const start = createNode({
    type: 'ellipse',
    x: 300,
    y: 50,
    text: '开始',
    bgColor: '#dcfce7',
    borderColor: '#16a34a',
  });

  const inputInfo = createNode({
    type: 'parallelogram',
    x: 300,
    y: 150,
    text: '填写注册信息',
    bgColor: '#dbeafe',
    borderColor: '#2563eb',
  });

  const validate = createNode({
    type: 'diamond',
    x: 300,
    y: 250,
    text: '信息验证',
    bgColor: '#fef3c7',
    borderColor: '#d97706',
  });

  const sendCode = createNode({
    type: 'rectangle',
    x: 300,
    y: 370,
    text: '发送验证码',
    bgColor: '#ffffff',
    borderColor: '#1e40af',
  });

  const inputCode = createNode({
    type: 'parallelogram',
    x: 300,
    y: 470,
    text: '输入验证码',
    bgColor: '#dbeafe',
    borderColor: '#2563eb',
  });

  const codeCorrect = createNode({
    type: 'diamond',
    x: 300,
    y: 570,
    text: '验证码正确?',
    bgColor: '#fef3c7',
    borderColor: '#d97706',
  });

  const createAccount = createNode({
    type: 'rounded-rect',
    x: 300,
    y: 680,
    text: '创建账户',
    bgColor: '#f3e8ff',
    borderColor: '#9333ea',
  });

  const retry = createNode({
    type: 'rectangle',
    x: 560,
    y: 300,
    text: '重新填写',
    bgColor: '#fee2e2',
    borderColor: '#dc2626',
  });

  const codeRetry = createNode({
    type: 'rectangle',
    x: 560,
    y: 570,
    text: '重新验证',
    bgColor: '#fee2e2',
    borderColor: '#dc2626',
  });

  const end = createNode({
    type: 'ellipse',
    x: 300,
    y: 780,
    text: '注册成功',
    bgColor: '#dcfce7',
    borderColor: '#16a34a',
  });

  const nodes = [start, inputInfo, validate, sendCode, inputCode, codeCorrect, createAccount, retry, codeRetry, end];

  const lines = [
    createLine({ fromNodeId: start.id, toNodeId: inputInfo.id }),
    createLine({ fromNodeId: inputInfo.id, toNodeId: validate.id }),
    createLine({ fromNodeId: validate.id, toNodeId: sendCode.id, label: '通过' }),
    createLine({ fromNodeId: validate.id, toNodeId: retry.id, fromAnchor: 'right', toAnchor: 'left', label: '格式错误' }),
    createLine({ fromNodeId: retry.id, toNodeId: inputInfo.id, fromAnchor: 'top', toAnchor: 'right', type: 'curve' }),
    createLine({ fromNodeId: sendCode.id, toNodeId: inputCode.id }),
    createLine({ fromNodeId: inputCode.id, toNodeId: codeCorrect.id }),
    createLine({ fromNodeId: codeCorrect.id, toNodeId: createAccount.id, label: '是' }),
    createLine({ fromNodeId: codeCorrect.id, toNodeId: codeRetry.id, fromAnchor: 'right', toAnchor: 'left', label: '否' }),
    createLine({ fromNodeId: codeRetry.id, toNodeId: inputCode.id, fromAnchor: 'top', toAnchor: 'right', type: 'curve' }),
    createLine({ fromNodeId: createAccount.id, toNodeId: end.id }),
  ];

  return {
    id: nanoid(),
    title: '用户注册流程',
    mode: 'flowchart',
    nodes,
    lines,
    groups: [],
    comments: [],
    versions: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

export function generateMindMapTemplate(): Diagram {
  const center = createNode({
    type: 'rounded-rect',
    x: 350,
    y: 270,
    width: 160,
    height: 80,
    text: '产品规划',
    fontSize: 18,
    bgColor: '#3b82f6',
    borderColor: '#1e40af',
    borderWidth: 3,
  });

  const market = createNode({
    type: 'rounded-rect',
    x: 100,
    y: 100,
    text: '市场分析',
    bgColor: '#fef3c7',
    borderColor: '#d97706',
  });

  const user = createNode({
    type: 'rounded-rect',
    x: 100,
    y: 200,
    text: '用户调研',
    bgColor: '#fef3c7',
    borderColor: '#d97706',
  });

  const competitor = createNode({
    type: 'rounded-rect',
    x: 100,
    y: 300,
    text: '竞品分析',
    bgColor: '#fef3c7',
    borderColor: '#d97706',
  });

  const product = createNode({
    type: 'rounded-rect',
    x: 100,
    y: 400,
    text: '产品定位',
    bgColor: '#fef3c7',
    borderColor: '#d97706',
  });

  const features = createNode({
    type: 'rounded-rect',
    x: 600,
    y: 100,
    text: '核心功能',
    bgColor: '#dcfce7',
    borderColor: '#16a34a',
  });

  const design = createNode({
    type: 'rounded-rect',
    x: 600,
    y: 200,
    text: 'UI/UX设计',
    bgColor: '#dcfce7',
    borderColor: '#16a34a',
  });

  const tech = createNode({
    type: 'rounded-rect',
    x: 600,
    y: 300,
    text: '技术方案',
    bgColor: '#dcfce7',
    borderColor: '#16a34a',
  });

  const timeline = createNode({
    type: 'rounded-rect',
    x: 600,
    y: 400,
    text: '项目排期',
    bgColor: '#dcfce7',
    borderColor: '#16a34a',
  });

  const f1 = createNode({
    type: 'rounded-rect',
    x: 780,
    y: 60,
    text: '用户管理',
    fontSize: 12,
    bgColor: '#f0fdf4',
    borderColor: '#86efac',
    width: 100,
    height: 40,
  });

  const f2 = createNode({
    type: 'rounded-rect',
    x: 780,
    y: 110,
    text: '数据分析',
    fontSize: 12,
    bgColor: '#f0fdf4',
    borderColor: '#86efac',
    width: 100,
    height: 40,
  });

  const f3 = createNode({
    type: 'rounded-rect',
    x: 780,
    y: 160,
    text: '消息推送',
    fontSize: 12,
    bgColor: '#f0fdf4',
    borderColor: '#86efac',
    width: 100,
    height: 40,
  });

  const t1 = createNode({
    type: 'rounded-rect',
    x: 780,
    y: 360,
    text: '第一阶段',
    fontSize: 12,
    bgColor: '#f0fdf4',
    borderColor: '#86efac',
    width: 100,
    height: 40,
  });

  const t2 = createNode({
    type: 'rounded-rect',
    x: 780,
    y: 410,
    text: '第二阶段',
    fontSize: 12,
    bgColor: '#f0fdf4',
    borderColor: '#86efac',
    width: 100,
    height: 40,
  });

  const t3 = createNode({
    type: 'rounded-rect',
    x: 780,
    y: 460,
    text: '第三阶段',
    fontSize: 12,
    bgColor: '#f0fdf4',
    borderColor: '#86efac',
    width: 100,
    height: 40,
  });

  const nodes = [center, market, user, competitor, product, features, design, tech, timeline, f1, f2, f3, t1, t2, t3];

  const lines = [
    createLine({ fromNodeId: center.id, toNodeId: market.id, fromAnchor: 'left', toAnchor: 'right', type: 'curve', arrowEnd: 'none' }),
    createLine({ fromNodeId: center.id, toNodeId: user.id, fromAnchor: 'left', toAnchor: 'right', type: 'curve', arrowEnd: 'none' }),
    createLine({ fromNodeId: center.id, toNodeId: competitor.id, fromAnchor: 'left', toAnchor: 'right', type: 'curve', arrowEnd: 'none' }),
    createLine({ fromNodeId: center.id, toNodeId: product.id, fromAnchor: 'left', toAnchor: 'right', type: 'curve', arrowEnd: 'none' }),
    createLine({ fromNodeId: center.id, toNodeId: features.id, fromAnchor: 'right', toAnchor: 'left', type: 'curve', arrowEnd: 'none' }),
    createLine({ fromNodeId: center.id, toNodeId: design.id, fromAnchor: 'right', toAnchor: 'left', type: 'curve', arrowEnd: 'none' }),
    createLine({ fromNodeId: center.id, toNodeId: tech.id, fromAnchor: 'right', toAnchor: 'left', type: 'curve', arrowEnd: 'none' }),
    createLine({ fromNodeId: center.id, toNodeId: timeline.id, fromAnchor: 'right', toAnchor: 'left', type: 'curve', arrowEnd: 'none' }),
    createLine({ fromNodeId: features.id, toNodeId: f1.id, fromAnchor: 'right', toAnchor: 'left', type: 'curve', arrowEnd: 'none' }),
    createLine({ fromNodeId: features.id, toNodeId: f2.id, fromAnchor: 'right', toAnchor: 'left', type: 'curve', arrowEnd: 'none' }),
    createLine({ fromNodeId: features.id, toNodeId: f3.id, fromAnchor: 'right', toAnchor: 'left', type: 'curve', arrowEnd: 'none' }),
    createLine({ fromNodeId: timeline.id, toNodeId: t1.id, fromAnchor: 'right', toAnchor: 'left', type: 'curve', arrowEnd: 'none' }),
    createLine({ fromNodeId: timeline.id, toNodeId: t2.id, fromAnchor: 'right', toAnchor: 'left', type: 'curve', arrowEnd: 'none' }),
    createLine({ fromNodeId: timeline.id, toNodeId: t3.id, fromAnchor: 'right', toAnchor: 'left', type: 'curve', arrowEnd: 'none' }),
  ];

  return {
    id: nanoid(),
    title: '产品规划思维导图',
    mode: 'mindmap',
    nodes,
    lines,
    groups: [],
    comments: [],
    versions: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

export function generateOrgChartTemplate(): Diagram {
  const ceo = createNode({
    type: 'rounded-rect',
    x: 330,
    y: 50,
    width: 180,
    text: '首席执行官 (CEO)',
    bgColor: '#3b82f6',
    borderColor: '#1e40af',
    borderWidth: 3,
  });

  const cto = createNode({
    type: 'rounded-rect',
    x: 50,
    y: 180,
    text: '技术总监 (CTO)',
    bgColor: '#8b5cf6',
    borderColor: '#6d28d9',
  });

  const coo = createNode({
    type: 'rounded-rect',
    x: 240,
    y: 180,
    text: '运营总监 (COO)',
    bgColor: '#ec4899',
    borderColor: '#be185d',
  });

  const cfo = createNode({
    type: 'rounded-rect',
    x: 430,
    y: 180,
    text: '财务总监 (CFO)',
    bgColor: '#10b981',
    borderColor: '#059669',
  });

  const cmo = createNode({
    type: 'rounded-rect',
    x: 620,
    y: 180,
    text: '市场总监 (CMO)',
    bgColor: '#f59e0b',
    borderColor: '#d97706',
  });

  const dev1 = createNode({
    type: 'rectangle',
    x: 0,
    y: 310,
    text: '研发一部',
    bgColor: '#ede9fe',
    borderColor: '#a78bfa',
  });

  const dev2 = createNode({
    type: 'rectangle',
    x: 150,
    y: 310,
    text: '研发二部',
    bgColor: '#ede9fe',
    borderColor: '#a78bfa',
  });

  const qa = createNode({
    type: 'rectangle',
    x: 300,
    y: 310,
    text: '质量保障部',
    bgColor: '#fce7f3',
    borderColor: '#f472b6',
  });

  const ops = createNode({
    type: 'rectangle',
    x: 450,
    y: 310,
    text: '运营部',
    bgColor: '#d1fae5',
    borderColor: '#6ee7b7',
  });

  const finance = createNode({
    type: 'rectangle',
    x: 600,
    y: 310,
    text: '财务部',
    bgColor: '#d1fae5',
    borderColor: '#6ee7b7',
  });

  const market = createNode({
    type: 'rectangle',
    x: 750,
    y: 310,
    text: '市场部',
    bgColor: '#fef3c7',
    borderColor: '#fcd34d',
  });

  const sales = createNode({
    type: 'rectangle',
    x: 900,
    y: 310,
    text: '销售部',
    bgColor: '#fef3c7',
    borderColor: '#fcd34d',
  });

  const nodes = [ceo, cto, coo, cfo, cmo, dev1, dev2, qa, ops, finance, market, sales];

  const lines = [
    createLine({ fromNodeId: ceo.id, toNodeId: cto.id }),
    createLine({ fromNodeId: ceo.id, toNodeId: coo.id }),
    createLine({ fromNodeId: ceo.id, toNodeId: cfo.id }),
    createLine({ fromNodeId: ceo.id, toNodeId: cmo.id }),
    createLine({ fromNodeId: cto.id, toNodeId: dev1.id }),
    createLine({ fromNodeId: cto.id, toNodeId: dev2.id }),
    createLine({ fromNodeId: coo.id, toNodeId: qa.id }),
    createLine({ fromNodeId: coo.id, toNodeId: ops.id }),
    createLine({ fromNodeId: cfo.id, toNodeId: finance.id }),
    createLine({ fromNodeId: cmo.id, toNodeId: market.id }),
    createLine({ fromNodeId: cmo.id, toNodeId: sales.id }),
  ];

  return {
    id: nanoid(),
    title: '公司组织架构图',
    mode: 'flowchart',
    nodes,
    lines,
    groups: [],
    comments: [],
    versions: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

export function generateTemplate(templateId: string): Diagram | null {
  switch (templateId) {
    case 'software-dev':
      return generateSoftwareDevTemplate();
    case 'project-approval':
      return generateProjectApprovalTemplate();
    case 'user-registration':
      return generateUserRegistrationTemplate();
    case 'mindmap-example':
      return generateMindMapTemplate();
    case 'org-chart':
      return generateOrgChartTemplate();
    default:
      return null;
  }
}
