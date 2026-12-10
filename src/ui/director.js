/**
 * 琼关智算 · 3 分钟决赛路演导演模式模块（src/ui/director.js）
 *
 * 特性：
 * - 严格对齐《3分钟决赛路演逐字稿》6 幕黄金剧情（0:00–3:00）
 * - 底部浮出半透明深海蓝导演控制条，仅作引导叠加，完全不阻挡评委或选手直接改数复算
 * - 支持键盘 ← / → 翻幕、Esc 退出（输入框聚焦时自动让行不劫持按键）
 * - 内置 3 分钟路演计时器、6 幕进度点、3 句核心讲稿提词与一键互动演示按钮
 */

(function (globalScope) {
  'use strict';

  function esc(str) {
    return String(str === null || str === undefined ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  const ACTS = [
    {
      index: 0,
      badge: '第 1 幕 / 6',
      shortTitle: '1. 精准验真',
      title: '零容错精准验真：P2 (30.00%) → P3 (29.97% 差 100 元)',
      duration: '0:00 – 0:30 · 建议 30 秒',
      anchor: '完成度 40 · 实用性 20',
      cues: [
        '开场破题：海南加工增值免关税已惠及超 121 亿元货值、省税 9.2 亿；琼关智算 100% 离线单文件运行，先看官方基准 P2（46.28 万 → 恰好 30.00% 达标）。',
        '一键点切 P3（仅少 100 元 = 46.27 万）：仪表盘瞬间翻红至 29.9719%，并精准反推出提价缺口 0.01 万元。',
        '技术铁证：全程采用 BigInt 定点整数交叉相乘（10×S ≥ 13×D），哪怕 29.999% 也绝不先四舍五入放水！'
      ],
      enter(ctx) {
        ctx.closeAI();
        ctx.closeModal();
        ctx.switchView('workbench');
        ctx.loadScenario('P2', { silent: true });
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
      actions: [
        {
          label: '✅ 切至 P2 (46.28万 · 30.00%)',
          tone: 'primary',
          run(ctx) {
            ctx.switchView('workbench');
            ctx.loadScenario('P2', { silent: true });
            ctx.showToast('第 1 幕对比：官方基准 P2，恰好 30.0000% 达标');
          }
        },
        {
          label: '🔴 切至 P3 (46.27万 · 差100元拦截)',
          tone: 'danger',
          run(ctx) {
            ctx.switchView('workbench');
            ctx.loadScenario('P3', { silent: true });
            ctx.showToast('第 1 幕对比：仅少 100 元，真实 29.9719% 严格拦截！');
          }
        }
      ]
    },
    {
      index: 1,
      badge: '第 2 幕 / 6',
      shortTitle: '2. 政策红线',
      title: '达标 ≠ 免税：D4 (42% 微小加工否决) / D5 (36% 小麦配额拦截)',
      duration: '0:30 – 1:00 · 建议 30 秒',
      anchor: '实用性 20 · 完成度 40',
      cues: [
        '直击误区：真实关务里“增值率达到 30%”绝不等于一定免关税，系统将“数学比例”与“5 道法定门槛”严格双层解耦。',
        '看反例 D4（42% 贴标换包装）：结论一绿灯，结论二依据海关总署 158 号公告第十一条直接一票否决。',
        '切至 D5（36% 进口小麦）：HS 10019900 自动命中关税配额与 83 号公告四类措施红线，每条结论旁均可一键核验法条原文。'
      ],
      enter(ctx) {
        ctx.closeAI();
        ctx.closeModal();
        ctx.switchView('workbench');
        ctx.loadScenario('D4', { silent: true });
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
      actions: [
        {
          label: '🛑 D4 · 42% 微小加工一票否决',
          tone: 'danger',
          run(ctx) {
            ctx.switchView('workbench');
            ctx.loadScenario('D4', { silent: true });
            ctx.showToast('D4：比例 42% 通过，微小加工红线拦截！');
          }
        },
        {
          label: '🌾 D5 · 36% 小麦四类措施拦截',
          tone: 'warn',
          run(ctx) {
            ctx.switchView('workbench');
            ctx.loadScenario('D5', { silent: true });
            ctx.showToast('D5：HS 10019900 自动触发关税配额四类措施拦截！');
          }
        },
        {
          label: '📖 弹开 158 号公告法条',
          tone: 'ghost',
          run(ctx) {
            ctx.openModal('P-158-11');
          }
        }
      ]
    },
    {
      index: 2,
      badge: '第 3 幕 / 6',
      shortTitle: '3. 双红利破局',
      title: '封关双红利合法逆袭：D2 海南自产扣除 + D3 累计码跨厂接力',
      duration: '1:00 – 1:35 · 建议 35 秒',
      anchor: '产业价值 20 · 创新性 20',
      cues: [
        '第一招（琼府办 34 号文）：看 D2 崖州海洋生科当前仅 26.80%，点击一键替换 2.47 万海南自产料件，零涨价瞬间跃升至 30%+ 翻绿达标！',
        '第二招（海口海关 6 号公告）：切至 D3 洋浦珍珠产业链，上游 17.14%、下游 18.01% 单厂均不达标。',
        '凭上游“累计码”随专用账册跨厂结转合并核算，总增值率直冲 35.00%，单批合法立省 21 万元进口关税！'
      ],
      enter(ctx) {
        ctx.closeAI();
        ctx.closeModal();
        ctx.loadScenario('D2', { silent: true });
        ctx.switchView('optimizer');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
      actions: [
        {
          label: '🌱 D2 一键应用海南自产逆袭',
          tone: 'pass',
          run(ctx) {
            ctx.loadScenario('D2', { silent: true });
            ctx.switchView('optimizer');
            ctx.applyHainanOptimize();
          }
        },
        {
          label: '🔗 切换 D3 上下游累计码 (35%)',
          tone: 'primary',
          run(ctx) {
            ctx.loadScenario('D3', { silent: true });
            ctx.switchView('optimizer');
            ctx.showToast('D3：上游 17.14% + 下游 18.01% → 累计码合并 35.00% 省税 21 万！');
          }
        }
      ]
    },
    {
      index: 3,
      badge: '第 4 幕 / 6',
      shortTitle: '4. 税负与划算度',
      title: '算清真实生意账：二线税负瀑布图 + 商业划算度决策卡 & 临界曲线',
      duration: '1:35 – 2:05 · 建议 30 秒',
      anchor: '产业价值 20 · 创新性 20',
      cues: [
        '看二线税负瀑布图：达标只免不可抵扣进口关税（纯毛利），进口增消税仍须照章缴纳，并提供 G-009 双计税基数一键透明切换。',
        '看商业划算度决策卡：横向拉齐“直接补税硬成本 / 提价丢单与 273 号令审价风险 / 降本 / 海南自产替代”四条路径。',
        '看原生 SVG 30% 临界曲线：该凑就合法凑，强行提价得不偿失时坦诚提醒理性补税——这才是真正懂生意的 CFO 级工具。'
      ],
      enter(ctx) {
        ctx.closeAI();
        ctx.closeModal();
        ctx.loadScenario('P4', { silent: true });
        ctx.switchView('optimizer');
        setTimeout(() => {
          const el = document.getElementById('economicsCardAnchor');
          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 60);
      },
      actions: [
        {
          label: '🔄 切换 G-009 增消税基数口径',
          tone: 'primary',
          run(ctx) {
            ctx.switchView('optimizer');
            ctx.toggleTaxBaseView();
            const el = document.getElementById('taxBillAnchor');
            if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        },
        {
          label: '⚖️ 对比 P4 理性止损 vs D2 自产优先',
          tone: 'warn',
          run(ctx) {
            const nextId = ctx.getScenarioId() === 'P4' ? 'D2' : 'P4';
            ctx.loadScenario(nextId, { silent: true });
            ctx.switchView('optimizer');
            const el = document.getElementById('economicsCardAnchor');
            if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
            ctx.showToast(nextId === 'P4' ? 'P4：强行提价风险高，系统坦诚提示权衡直接补税' : 'D2：首选零改价海南自产替代立省 8 万元关税');
          }
        }
      ]
    },
    {
      index: 4,
      badge: '第 5 幕 / 6',
      shortTitle: '5. 离线闭环',
      title: '规模化落地闭环：2,323 项 HS 秒查 + 鼓励类速查 + 批量看板 + A4 底稿',
      duration: '2:05 – 2:30 · 建议 25 秒',
      anchor: '完成度 40 · 实用性 20',
      cues: [
        '全量离线内嵌财关税 13 号文 2,323 项进口征税清单与 2024 鼓励类 14 大类关键词速查，断网毫秒级检索并自动标出配额风险。',
        '下方坦诚公开署税函〔2025〕81 号等 9 项政策复核缺口台账，绝不编造一条未公开条文或报关代码。',
        '一键切至 8 票多票批量看板（支持 CSV 批量体检导出）与 A4 可打印合规审计底稿，形成日常关务作业完整闭环。'
      ],
      enter(ctx) {
        ctx.closeAI();
        ctx.closeModal();
        ctx.switchView('compliance');
        ctx.demoHsSearch('10019900');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
      actions: [
        {
          label: '🔎 秒查 13 号文 (10019900)',
          tone: 'primary',
          run(ctx) {
            ctx.switchView('compliance');
            ctx.demoHsSearch('10019900');
            ctx.showToast('已离线秒查 10019900（小麦）并命中四类措施预警');
          }
        },
        {
          label: '📊 切换 8 票批量看板',
          tone: 'ghost',
          run(ctx) {
            ctx.switchView('batch');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
        },
        {
          label: '🧾 预览 A4 审计底稿',
          tone: 'ghost',
          run(ctx) {
            ctx.switchView('audit');
            const el = document.getElementById('auditReportCardAnchor');
            if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        }
      ]
    },
    {
      index: 5,
      badge: '第 6 幕 / 6',
      shortTitle: '6. AI 抽取与互动',
      title: 'AI 懂人话、引擎管真账 + 邀请评委现场任意改数验真',
      duration: '2:30 – 3:00 · 建议 30 秒',
      anchor: '创新性 20 · 完成度 40',
      cues: [
        '核心理念：财税关务绝不让大模型直接算数！AI 抽屉只负责听懂杂乱中文单据、抽取参数并做带文号法条问答。',
        '点击一键演示抽取，所有金额与 30% 门槛立即交由 28 项单元测试校验的 BigInt 确定性内核一锤定音。',
        '整套工作台打包为单个 100% 离线 HTML，数据零出域；欢迎各位评委现在随便报数改数、当场复算验证！'
      ],
      enter(ctx) {
        ctx.closeModal();
        ctx.switchView('workbench');
        ctx.openAIWithExample();
      },
      actions: [
        {
          label: '🤖 打开 AI 抽屉填入示例文案',
          tone: 'primary',
          run(ctx) {
            ctx.switchView('workbench');
            ctx.openAIWithExample();
          }
        },
        {
          label: '⚡ 一键执行抽取并回填精算',
          tone: 'pass',
          run(ctx) {
            ctx.triggerExtractRun();
          }
        },
        {
          label: '🎯 退回测算台·邀评委自由改数',
          tone: 'ghost',
          run(ctx) {
            ctx.closeAI();
            ctx.switchView('workbench');
            window.scrollTo({ top: 0, behavior: 'smooth' });
            const el = document.getElementById('inpSalesPrice');
            if (el) el.focus();
          }
        }
      ]
    }
  ];

  function createDirector(ctx) {
    let active = false;
    let currentAct = 0;
    let collapsed = false;
    let elapsedSec = 0;
    let timerId = null;

    const dock = document.getElementById('directorDock');
    const triggerBtn = document.getElementById('btnDirectorMode');

    function fmtTime(sec) {
      const m = Math.floor(sec / 60);
      const s = sec % 60;
      return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }

    function updateTimerUI() {
      const el = document.getElementById('directorTimerVal');
      if (!el) return;
      el.textContent = `${fmtTime(elapsedSec)} / 03:00`;
      el.classList.toggle('overtime', elapsedSec > 180);
    }

    function startTimer() {
      stopTimer();
      timerId = setInterval(() => {
        elapsedSec += 1;
        updateTimerUI();
      }, 1000);
    }

    function stopTimer() {
      if (timerId) {
        clearInterval(timerId);
        timerId = null;
      }
    }

    function renderDock() {
      if (!dock) return;
      if (!active) {
        dock.classList.remove('open');
        dock.innerHTML = '';
        document.body.classList.remove('director-active');
        if (triggerBtn) triggerBtn.classList.remove('is-active');
        return;
      }

      document.body.classList.add('director-active');
      if (triggerBtn) triggerBtn.classList.add('is-active');
      dock.classList.add('open');
      dock.classList.toggle('collapsed', collapsed);

      const act = ACTS[currentAct];

      dock.innerHTML = `
        <div class="director-top-row">
          <div class="director-meta-left">
            <span class="director-live-pill">🎬 3分钟路演导演模式</span>
            <span class="director-act-badge">${esc(act.badge)}</span>
            <strong class="director-act-title">${esc(act.title)}</strong>
          </div>
          <div class="director-meta-right">
            <span class="director-duration">${esc(act.duration)}</span>
            <span id="directorTimerVal" class="director-timer mono ${elapsedSec > 180 ? 'overtime' : ''}">${fmtTime(elapsedSec)} / 03:00</span>
            <button id="btnDirectorResetTime" class="dir-icon-btn" type="button" title="重置计时器">↺</button>
            <button id="btnDirectorCollapse" class="dir-icon-btn" type="button" title="${collapsed ? '展开讲稿提词' : '收起提词条'}">${collapsed ? '展开提词 ▲' : '精简 ▼'}</button>
            <button id="btnDirectorExit" class="dir-icon-btn dir-exit" type="button" title="退出路演模式 (Esc)">✕ 退出</button>
          </div>
        </div>

        <div class="director-progress-row" role="tablist" aria-label="6幕进度切换">
          ${ACTS.map((a, idx) => `
            <button class="director-step-dot ${idx === currentAct ? 'active' : (idx < currentAct ? 'visited' : '')}"
                    data-dir-act="${idx}" type="button" role="tab" aria-selected="${idx === currentAct}">
              <span class="step-num">${idx + 1}</span>
              <span>${esc(a.shortTitle.replace(/^\d+\.\s*/, ''))}</span>
            </button>
          `).join('')}
        </div>

        ${collapsed ? '' : `
        <div class="director-body-row">
          <div class="director-cues">
            <div class="director-cues-head">
              <span>🎙️ 核心讲稿提词（不阻挡上方页面自由改数）</span>
              <span class="director-anchor-pill">评分锚点：${esc(act.anchor)}</span>
            </div>
            <ol class="director-cue-list">
              ${act.cues.map((c) => `<li>${esc(c)}</li>`).join('')}
            </ol>
          </div>
          <div class="director-actions-col">
            <div class="director-action-btns">
              ${act.actions.map((ac, i) => `
                <button class="dir-action-btn tone-${esc(ac.tone || 'primary')}" data-dir-action="${i}" type="button">
                  ${esc(ac.label)}
                </button>
              `).join('')}
            </div>
            <div class="director-nav-btns">
              <button id="btnDirPrev" class="dir-nav-btn" type="button" ${currentAct === 0 ? 'disabled' : ''}>← 上一幕</button>
              <button id="btnDirNext" class="dir-nav-btn dir-nav-next" type="button">
                ${currentAct < ACTS.length - 1 ? '下一幕 →' : '🎉 结束并自由互动'}
              </button>
            </div>
          </div>
        </div>
        `}
      `;

      // 绑定控制条内部按钮
      const btnExit = document.getElementById('btnDirectorExit');
      if (btnExit) btnExit.addEventListener('click', exit);

      const btnCollapse = document.getElementById('btnDirectorCollapse');
      if (btnCollapse) {
        btnCollapse.addEventListener('click', () => {
          collapsed = !collapsed;
          renderDock();
        });
      }

      const btnResetTime = document.getElementById('btnDirectorResetTime');
      if (btnResetTime) {
        btnResetTime.addEventListener('click', () => {
          elapsedSec = 0;
          updateTimerUI();
        });
      }

      dock.querySelectorAll('[data-dir-act]').forEach((btn) => {
        btn.addEventListener('click', () => goToAct(Number(btn.dataset.dirAct)));
      });

      dock.querySelectorAll('[data-dir-action]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const action = act.actions[Number(btn.dataset.dirAction)];
          if (action && typeof action.run === 'function') {
            action.run(ctx);
          }
        });
      });

      const btnPrev = document.getElementById('btnDirPrev');
      if (btnPrev) btnPrev.addEventListener('click', prev);

      const btnNext = document.getElementById('btnDirNext');
      if (btnNext) {
        btnNext.addEventListener('click', () => {
          if (currentAct < ACTS.length - 1) {
            next();
          } else {
            exit();
            ctx.closeAI();
            ctx.switchView('workbench');
            ctx.showToast('3 分钟路演演示结束，现已进入自由改数互动模式！');
          }
        });
      }
    }

    function goToAct(idx) {
      if (idx < 0 || idx >= ACTS.length) return;
      currentAct = idx;
      const act = ACTS[currentAct];
      if (typeof act.enter === 'function') {
        act.enter(ctx);
      }
      renderDock();
    }

    function start(startIdx = 0) {
      active = true;
      collapsed = false;
      elapsedSec = 0;
      startTimer();
      goToAct(startIdx);
    }

    function exit() {
      if (!active) return;
      active = false;
      stopTimer();
      renderDock();
    }

    function toggle() {
      if (active) exit();
      else start(0);
    }

    function next() {
      if (!active) return;
      if (currentAct < ACTS.length - 1) {
        goToAct(currentAct + 1);
      }
    }

    function prev() {
      if (!active) return;
      if (currentAct > 0) {
        goToAct(currentAct - 1);
      }
    }

    function isActive() {
      return active;
    }

    function getCurrentActIndex() {
      return currentAct;
    }

    // 键盘 ← / → 翻幕（严禁在输入框聚焦时劫持）
    document.addEventListener('keydown', (e) => {
      if (!active) return;
      const tag = (e.target && e.target.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target && e.target.isContentEditable)) {
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        next();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        prev();
      }
    });

    return {
      start,
      exit,
      toggle,
      next,
      prev,
      goToAct,
      isActive,
      getCurrentActIndex,
      totalActs: ACTS.length
    };
  }

  globalScope.HainanDirector = {
    createDirector,
    ACTS
  };
})(typeof window !== 'undefined' ? window : globalThis);
