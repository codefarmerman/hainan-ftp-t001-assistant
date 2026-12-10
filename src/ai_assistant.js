/**
 * 离线政策检索 + 可选大模型 AI 增强助手模块
 *
 * 原则：
 * 1. 未配置 API Key 时，100% 离线可用：本地自然语言规则抽取 + 本地法条库全文检索。
 * 2. 配置 API Key 后（支持 OpenAI 兼容接口如 DeepSeek/Qwen/OpenAI/Ollama，及 Gemini），
 *    仅用 LLM 做单据语义抽取与带文号溯源的政策解释，所有数学计算严格交由本地 BigInt 确定性引擎执行。
 */

(function (globalScope) {
  'use strict';

  const STORAGE_KEY = 'hainan_t001_ai_cfg_v1';

  const DEFAULT_CONFIG = {
    provider: 'openai_compat', // 'openai_compat' | 'gemini'
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    apiKey: ''
  };

  function loadConfig() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_CONFIG };
      return { ...DEFAULT_CONFIG, ...JSON.parse(raw) };
    } catch {
      return { ...DEFAULT_CONFIG };
    }
  }

  function saveConfig(cfg) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...DEFAULT_CONFIG, ...cfg }));
    } catch {
      // 忽略部分隐私模式下 localStorage 受限
    }
  }

  function hasApiKey() {
    const cfg = loadConfig();
    return Boolean(cfg.apiKey && cfg.apiKey.trim().length > 6);
  }

  /**
   * 离线本地政策检索（按关键词与同义词打分匹配最相关法条）
   */
  function searchLocalPolicies(question, kb) {
    const q = String(question || '').trim().toLowerCase();
    const articles = (kb && kb.policyArticles) || [];
    if (!q) return articles.slice(0, 4);

    // 简易中文分片 + 关键词匹配
    const tokens = q.split(/[\s,，。？！?!、；;：:（）()]+/).filter((t) => t.length >= 1);
    const scored = articles.map((art) => {
      let score = 0;
      const haystack = `${art.docNo} ${art.article} ${art.title} ${art.tag} ${art.summary} ${(art.keywords || []).join(' ')}`.toLowerCase();
      if (haystack.includes(q)) score += 10;
      (art.keywords || []).forEach((kw) => {
        if (q.includes(kw.toLowerCase())) score += 6;
      });
      tokens.forEach((tk) => {
        if (tk.length >= 2 && haystack.includes(tk)) score += 3;
      });
      // 双字滑动匹配提升中文召回
      for (let i = 0; i < q.length - 1; i++) {
        const bi = q.slice(i, i + 2);
        if (/[\u4e00-\u9fa5]{2}/.test(bi) && haystack.includes(bi)) {
          score += 1;
        }
      }
      return { art, score };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored.filter((s) => s.score > 0).slice(0, 4).map((s) => s.art);
  }

  /**
   * 调用外部大模型 API（原生 fetch，零外部依赖）
   */
  async function callLLM(systemPrompt, userPrompt) {
    const cfg = loadConfig();
    const apiKey = (cfg.apiKey || '').trim();
    if (!apiKey) {
      throw new Error('未填写 API Key');
    }

    if (cfg.provider === 'gemini') {
      const model = (cfg.model || 'gemini-2.0-flash').trim();
      const base = (cfg.baseUrl || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
      const url = `${base}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: { temperature: 0.2 }
        })
      });
      if (!resp.ok) {
        const errText = await resp.text();
        throw new Error(`Gemini API 错误 (${resp.status}): ${errText.slice(0, 180)}`);
      }
      const data = await resp.json();
      return data?.candidates?.[0]?.content?.parts?.[0]?.text || '未返回有效内容';
    } else {
      const base = (cfg.baseUrl || 'https://api.deepseek.com/v1').replace(/\/+$/, '');
      const url = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
      const resp = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: (cfg.model || 'deepseek-chat').trim(),
          temperature: 0.2,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt }
          ]
        })
      });
      if (!resp.ok) {
        const errText = await resp.text();
        throw new Error(`API 错误 (${resp.status}): ${errText.slice(0, 180)}`);
      }
      const data = await resp.json();
      return data?.choices?.[0]?.message?.content || '未返回有效内容';
    }
  }

  /**
   * 政策问答：优先走 LLM（若已配 Key），否则走 100% 离线法条溯源回答
   */
  async function askPolicyQuestion(question, currentEvalSummary, kb) {
    const matched = searchLocalPolicies(question, kb);

    if (!hasApiKey()) {
      if (matched.length === 0) {
        return {
          mode: 'offline',
          answer: '【离线政策检索模式】未在本地核心法条中匹配到直接关键词。建议尝试搜索：“30%公式”、“海南自产”、“累计码”、“微小加工”、“四类措施”、“确认码”、“二线口岸”或“增值税”。\n\n提示：您也可以在上方配置任意兼容 API Key 开启大模型深度对话模式。',
          citations: []
        };
      }
      const lines = [
        '【离线确定性法条溯源（零外网依赖）】为您精准定位到以下现行封关政策依据：\n'
      ];
      matched.forEach((m, i) => {
        lines.push(`${i + 1}. 【${m.docNo} · ${m.article}】${m.title}\n   要点：${m.summary}\n   （生效日：${m.effectiveDate} | 核验状态：${m.confidence}）\n`);
      });
      lines.push('注：以上内容均直接取自 2025-12-18 封关后官方现行文件归档，不构成正式报关或税务法律意见。');
      return {
        mode: 'offline',
        answer: lines.join('\n'),
        citations: matched.map((m) => m.id)
      };
    }

    const contextText = (matched.length ? matched : kb.policyArticles.slice(0, 6))
      .map((m) => `[${m.docNo} ${m.article}] ${m.title}：${m.summary}`)
      .join('\n');

    const systemPrompt =
      '你是海南自贸港加工增值免关税政策（2025年12月18日全岛封关后口径）专业关务顾问。' +
      '请严格依据提供的官方条文片段用简洁专业的简体中文回答，每一条核心结论必须注明文号与条款。' +
      '严禁编造未公开的报关单代码或署税函〔2025〕81号未公开内容；若涉及数字计算，提醒用户以左侧确定性引擎复算结果为准；文末注明仅作测算参考。';

    const userPrompt = `【参考官方政策片段】\n${contextText}\n\n【当前用户正在测算的业务摘要】\n${currentEvalSummary}\n\n【用户提问】\n${question}`;

    const reply = await callLLM(systemPrompt, userPrompt);
    return {
      mode: 'ai',
      answer: reply,
      citations: matched.map((m) => m.id)
    };
  }

  /**
   * 非结构化单据/自然语言抽取为测算表单参数
   * 无论离线还是 AI 模式，抽取完后都交由本地 HainanEngine 做确定性计算！
   */
  async function extractScenarioFromText(rawText, Engine) {
    if (!hasApiKey()) {
      const local = Engine.parseTextLocally(rawText);
      return {
        mode: 'offline',
        extracted: local
      };
    }

    const systemPrompt =
      '你是严谨的关务单据结构化抽取器。请仅从用户输入文本中提取以下 JSON 字段，严格只输出纯 JSON，不要任何 Markdown 代码块或额外解释：\n' +
      '{"productName":"字符串或null","hsCode":"8到10位数字或null","unitMode":"wan或yuan","importAmt":"数字字符串或null","dutyRate":"关税百分数如12或null","domesticAmt":"不含税境内料件数字或null","hainanSelf":"海南自产料件数字或null","salesPrice":"内销价数字或null","isTinyProcess":false,"isFour":false}';

    const text = await callLLM(systemPrompt, rawText);
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return { mode: 'offline_fallback', extracted: Engine.parseTextLocally(rawText) };
    }
    const parsed = JSON.parse(jsonMatch[0]);
    return { mode: 'ai', extracted: parsed };
  }

  const AIAssistant = {
    loadConfig,
    saveConfig,
    hasApiKey,
    searchLocalPolicies,
    askPolicyQuestion,
    extractScenarioFromText
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = AIAssistant;
  } else {
    globalScope.HainanAI = AIAssistant;
  }
})(typeof window !== 'undefined' ? window : globalThis);
