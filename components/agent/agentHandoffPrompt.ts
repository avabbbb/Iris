// 连接 → 「让你的 Agent 接入 Iris」：一段可复制的提示词，交给任何外部 Agent（Codex、Claude Code、WorkBuddy、
// DeepSeek Harness 或其他）。外部 Agent 接入 Iris 靠的是 Skill + CLI，不是常驻连接，所以这里不显示在线 / 离线。
//
// 提示词只写仓库里真实存在的 CLI 命令和参数：tests/agentHandoffPrompt.test.ts 把每一条 `iris:cli -- <命令>`
// 对照 tools/iris/core.js 的 COMMAND_REGISTRY、tools/iris/link/agent-commands.js 的 LINK_CLI_COMMANDS 和
// cli.js 自己处理的 ensure / --file / --output 检查一遍。改命令时改这里，测试会提醒。
import creativeApps from '../../tools/iris/contracts/creative-apps.v1.json';

type Lang = 'en' | 'zho';

export interface AgentHandoffContext {
  language?: Lang;
  /** HTTPS 线上页面：本机 http 不可达，改走 Iris Link（login web）。 */
  hosted: boolean;
  origin: string;
  /** 项目 id（同一项目的画布共用；旧数据里等于画布 id）。 */
  projectId?: string | null;
  projectTitle?: string | null;
  /** 当前画布 id（WorkflowProject.id，CLI 的 --project-id 指的就是它）。 */
  canvasId?: string | null;
  canvasTitle?: string | null;
  /** 附上「创作软件」可选段（creative-apps.v1.json）。 */
  includeCreativeApps?: boolean;
}

export const IRIS_REPO_URL = 'https://github.com/avabbbb/Iris';
/** 技能包在仓库里的位置（canonical Skill；Claude Code 读 .claude/skills/iris）。 */
export const IRIS_SKILL_PATHS = ['skills/iris/SKILL.md', '.claude/skills/iris/SKILL.md'] as const;

interface CreativeApp {
  id: string;
  label: string;
  route: string;
  official: boolean;
  server: string;
  cost: string;
  requiresLogin: boolean;
  installSteps: { zho: string[]; en: string[] };
}

export function creativeAppList(): CreativeApp[] {
  return (creativeApps as { creativeApps: CreativeApp[] }).creativeApps;
}

/** 单个创作软件的接入步骤（「复制接入步骤」复制的就是这一段）。 */
export function creativeAppSteps(app: CreativeApp, language: Lang = 'zho'): string {
  const zh = language === 'zho';
  const lines = [
    zh ? `${app.label}（${app.official ? '官方' : '第三方 / 社区'}：${app.server}）` : `${app.label} (${app.official ? 'official' : 'community'}: ${app.server})`,
    ...app.installSteps[zh ? 'zho' : 'en'].map((step, index) => `${index + 1}. ${step}`),
  ];
  if (app.cost) lines.push(zh ? `费用：${app.cost}` : `Cost: ${app.cost}`);
  if (app.requiresLogin) lines.push(zh ? '需要登录该软件的账号。' : 'Requires signing in to the app.');
  return lines.join('\n');
}

const cli = (command: string) => `npm run iris:cli -- ${command}`;

/** 生成给外部 Agent 的完整提示词。 */
export function buildAgentHandoffPrompt(context: AgentHandoffContext): string {
  const zh = (context.language ?? 'zho') === 'zho';
  const canvasId = context.canvasId || (zh ? '<画布id>' : '<canvas-id>');
  const projectLine = context.projectTitle || context.canvasTitle
    ? (zh
        ? `当前项目：${context.projectTitle ?? '未命名'}${context.projectId ? `（项目 id ${context.projectId}）` : ''}；当前画布：${context.canvasTitle ?? context.projectTitle ?? '未命名'}（画布 id ${canvasId}）。`
        : `Current project: ${context.projectTitle ?? 'Untitled'}${context.projectId ? ` (project id ${context.projectId})` : ''}; current canvas: ${context.canvasTitle ?? context.projectTitle ?? 'Untitled'} (canvas id ${canvasId}).`)
    : (zh ? '还没有打开项目：先让用户在 Iris 里打开一张画布。' : 'No project is open yet: ask the user to open a canvas in Iris first.');

  const prepare = context.hosted
    ? [
        cli(`login web --open --url ${context.origin} --scopes agent.read,agent.run,tools.invoke`),
        cli('link status --json'),
      ]
    : [cli('ensure --json'), cli('status --json')];

  const sections: string[] = [];
  if (zh) {
    sections.push(
      `你是在 Iris 里工作的 Agent。Iris 是用户正在看的可视化画布，你只通过 Iris CLI 和 Iris Skill 读写它，用户能实时看到每一处改动。`,
      projectLine,
      `一、装技能包\n仓库：${IRIS_REPO_URL}\ngit clone ${IRIS_REPO_URL}.git && cd Iris && npm install（需要 Node 22.19+）\n技能包：${IRIS_SKILL_PATHS[0]}（Claude Code 读 ${IRIS_SKILL_PATHS[1]}）。开始前完整读一遍，按里面的顺序做。`,
      `二、接上画布\n${prepare.join('\n')}\n${context.hosted ? '线上页面经 Iris Link 连接，模型 Key 一直留在用户浏览器里。' : '本地工作区经本机 Iris 服务连接。'}`,
      `三、读画布\n${cli(`workflow.inspect --project-id ${canvasId} --summary --json`)}\n${cli(`workflow.selection.get --project-id ${canvasId} --json`)}\n先核对项目名、节点名和节点数是否和用户说的一致，不一致就是读错了画布，先停下。`,
      `四、改画布\n${cli(`workflow.apply --project-id ${canvasId} --expected-revision <revision> --mutation-id <唯一 id> --operations '<JSON 数组>' --idempotency-key <同一个 id> --json`)}\n相关修改合并成一次 apply；改完再 inspect 一次，用用户的话说清楚画布上现在有什么。`,
      `五、生成（要花钱）\n${cli(`workflow.cost.estimate --project-id ${canvasId} --node-ids '["<节点 id>"]' --json`)}\n先把次数、模型和预计费用告诉用户，等用户在页面上确认后才运行：\n${cli(`workflow.node.run --project-id ${canvasId} --node-id <节点 id> --idempotency-key <key> --json`)}`,
      `六、本地素材（不需要 S3 / R2）\n导入：${cli('workflow.media.import --file <本地路径> --idempotency-key <key> --json')}\n导出：${cli(`workflow.export --node-ids '["<节点 id>"]' --output <本地路径> --json`)}`,
      `规则\n- 只通过 Iris CLI / Iris Skill 读写，不直接改前端状态、浏览器存储或服务商私有接口。\n- 付费生成、删除一律先让用户在页面上确认；你自己填的批准无效。\n- 不读、不写、不移动任何 API Key；缺服务就告诉用户去 Iris 设置里加。\n- 看不清的命令用 ${cli('command.schema --command <命令> --json')} 查参数。`,
      `不同 Agent 的小差别\n- Codex / Claude Code / 其他命令行 Agent：按上面做即可。\n- Iris 派给本机 Codex 的任务做成后，用户可以在 Iris 聊天左栏「本机 Codex 会话」点「存成 Skill」，下次同类任务照做：存下的是用户的要求、你走过的步骤和产出类型。所以产物写进授权目录，最后用一两句话说清做了什么；总结里不要写绝对路径或密钥。\n- WorkBuddy：在 Iris 仓库里运行 npm run workbuddy:build，把生成的 dist-workbuddy/iris 导入 WorkBuddy 的技能页。\n- DeepSeek Harness：npm run dsh:profile:install，再 npm run dsh:start，在 DSH 左侧切到「Iris」页签。`,
    );
  } else {
    sections.push(
      `You are an agent working in Iris, the visual canvas the user is looking at. Read and change it only through the Iris CLI and the Iris Skill; the user sees every change live.`,
      projectLine,
      `1. Install the skill pack\nRepository: ${IRIS_REPO_URL}\ngit clone ${IRIS_REPO_URL}.git && cd Iris && npm install (Node 22.19+)\nSkill pack: ${IRIS_SKILL_PATHS[0]} (Claude Code reads ${IRIS_SKILL_PATHS[1]}). Read it fully before starting and follow its order.`,
      `2. Connect to the canvas\n${prepare.join('\n')}\n${context.hosted ? 'The hosted page connects through Iris Link; model keys stay in the user’s browser.' : 'The local workspace connects through the local Iris service.'}`,
      `3. Read the canvas\n${cli(`workflow.inspect --project-id ${canvasId} --summary --json`)}\n${cli(`workflow.selection.get --project-id ${canvasId} --json`)}\nCheck that project title, node titles and node count match what the user describes; if not, you are on the wrong canvas: stop.`,
      `4. Change the canvas\n${cli(`workflow.apply --project-id ${canvasId} --expected-revision <revision> --mutation-id <unique id> --operations '<JSON array>' --idempotency-key <same id> --json`)}\nBatch related edits into one apply; inspect again afterwards and tell the user what is now on the canvas.`,
      `5. Generation (costs money)\n${cli(`workflow.cost.estimate --project-id ${canvasId} --node-ids '["<node id>"]' --json`)}\nTell the user the run count, model and estimated cost, and run only after they confirm on the page:\n${cli(`workflow.node.run --project-id ${canvasId} --node-id <node id> --idempotency-key <key> --json`)}`,
      `6. Local media (no S3 / R2 needed)\nImport: ${cli('workflow.media.import --file <local path> --idempotency-key <key> --json')}\nExport: ${cli(`workflow.export --node-ids '["<node id>"]' --output <local path> --json`)}`,
      `Rules\n- Read and write only through the Iris CLI / Iris Skill; never write frontend state, browser storage or provider private APIs.\n- Paid generation and deletion always need the user’s confirmation on the page; an approval you fill in yourself does not count.\n- Never read, write or move an API key; if a service is missing, tell the user to add it in Iris Settings.\n- Look up arguments with ${cli('command.schema --command <command> --json')}.`,
      `Per-agent notes\n- Codex / Claude Code / other CLI agents: follow the steps above.\n- When a task Iris handed to the local Codex works, the user can click Save as Skill under “Local Codex sessions” in the Iris chat sidebar to reuse it next time; it keeps the user’s ask, the steps you took and the output types. So write outputs into the authorized folder and end with one or two sentences on what you did; never put absolute paths or keys in that summary.\n- WorkBuddy: run npm run workbuddy:build in the Iris repo and import dist-workbuddy/iris on the WorkBuddy skills page.\n- DeepSeek Harness: npm run dsh:profile:install, then npm run dsh:start, and open the Iris tab in DSH.`,
    );
  }

  if (context.includeCreativeApps !== false) {
    const apps = creativeAppList();
    sections.push(
      (zh
        ? '可选：把 Iris 的成品交给创作软件（这些 MCP / 命令行由用户自己安装，Iris 不代为运行；只有用户要求时才做）\n'
        : 'Optional: hand Iris results to creative apps (the user installs these MCP servers / CLIs; Iris does not run them; only when the user asks)\n')
      + apps.map(app => creativeAppSteps(app, zh ? 'zho' : 'en')).join('\n\n'),
    );
  }
  return sections.join('\n\n');
}
