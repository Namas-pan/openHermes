export const PANEL_AGENT_DEBUG_VIEW = `
  // —— Agent Debug ——
  function renderAgentDebug() {
    const wrap = h('div');

    function renderPromptCard(title, text, emptyText) {
      return h('div', { className: 'card' },
        h('h3', {}, title),
        text
          ? h('div', { className: 'detail-panel' }, h('pre', {}, text))
          : h('div', { className: 'empty' }, emptyText || '暂无数据'),
      );
    }

    function renderPreviewCard(title, items, emptyText) {
      return h('div', { className: 'card' },
        h('h3', {}, title, h('span', { className: 'count' }, String(items.length))),
        items.length
          ? h('div', { className: 'preview-list' },
              ...items.map(item => h('div', { className: 'preview-item' },
                h('div', { className: 'preview-meta' }, '#' + item.index + ' · ' + item.role),
                h('div', { className: 'mono-block' }, item.contentPreview),
              )))
          : h('div', { className: 'empty' }, emptyText || '暂无数据'),
      );
    }

    const sessionInput = h('input', {
      placeholder: 'Session ID（默认当前会话）',
      value: sessionId || '',
    });

    async function load() {
      const requestedSession = (sessionInput.value || '').trim();
      const targetSession = requestedSession || sessionId || '';

      wrap.innerHTML = '';
      wrap.appendChild(h('div', { className: 'skeleton', style: { height: '220px', marginBottom: '12px' } }));

      try {
        let snapshot = null;
        if (targetSession) {
          snapshot = await api('/api/agent/debug/latest?sessionId=' + encodeURIComponent(targetSession));
        } else if (lastAgentDebug) {
          snapshot = lastAgentDebug;
        }

        wrap.innerHTML = '';
        if (!snapshot) {
          wrap.appendChild(h('div', { className: 'card' },
            h('div', { className: 'empty' },
              h('div', { className: 'icon' }, '🧭'),
              '先在聊天页发起一次对话，或输入一个已有的 sessionId。',
            ),
          ));
          return;
        }

        wrap.appendChild(h('div', { className: 'stat-grid' },
          h('div', { className: 'stat-card small' },
            h('div', { className: 'label' }, '模型'),
            h('div', { className: 'value small' }, snapshot.request?.model || '-'),
          ),
          h('div', { className: 'stat-card small' },
            h('div', { className: 'label' }, 'Skill'),
            h('div', { className: 'value small' }, snapshot.request?.skill || 'none'),
          ),
          h('div', { className: 'stat-card small' },
            h('div', { className: 'label' }, '工具数'),
            h('div', { className: 'value small' }, String(snapshot.request?.toolCount || 0)),
          ),
          h('div', { className: 'stat-card small' },
            h('div', { className: 'label' }, '压缩'),
            h('div', { className: 'value small' }, snapshot.compression?.applied ? '已触发' : '未触发'),
          ),
        ));

        wrap.appendChild(h('div', { className: 'card' },
          h('h3', {}, '请求上下文'),
          h('div', { className: 'row', style: { gap: '16px', flexWrap: 'wrap' } },
            h('div', {}, 'surface: ' + (snapshot.request?.surface || '-')),
            h('div', {}, 'history: ' + String(snapshot.request?.historyMessages || 0)),
            h('div', {}, 'conversation: ' + String(snapshot.request?.conversationMessages || 0)),
            h('div', {}, 'capturedAt: ' + fmtDate(Math.floor((snapshot.capturedAt || Date.now()) / 1000))),
          ),
        ));

        wrap.appendChild(renderPromptCard('最终 System Prompt', snapshot.prompt?.finalSystemPrompt, '暂无最终 prompt'));
        wrap.appendChild(h('div', { className: 'debug-grid' },
          renderPromptCard('基础 Prompt', snapshot.prompt?.baseSystemPrompt, '暂无基础 prompt'),
          renderPromptCard('Memory 注入', snapshot.prompt?.memorySection, '本次没有注入 memory'),
          renderPromptCard('Learning 注入', snapshot.prompt?.learningSection, '本次没有注入 learning'),
          renderPromptCard('Skill Prompt', snapshot.prompt?.skillSystemPrompt, '本次没有 skill prompt'),
        ));

        wrap.appendChild(h('div', { className: 'card' },
          h('h3', {}, 'Compression'),
          h('div', { className: 'stat-grid' },
            h('div', { className: 'stat-card small' },
              h('div', { className: 'label' }, '触发次数'),
              h('div', { className: 'value small' }, String(snapshot.compression?.count || 0)),
            ),
            h('div', { className: 'stat-card small' },
              h('div', { className: 'label' }, 'Summary 次数'),
              h('div', { className: 'value small' }, String(snapshot.compression?.summariesGenerated || 0)),
            ),
            h('div', { className: 'stat-card small' },
              h('div', { className: 'label' }, 'Token 前后'),
              h('div', { className: 'value small' },
                String(snapshot.compression?.lastTokensBefore || 0) + ' → ' + String(snapshot.compression?.lastTokensAfter || 0)),
            ),
            h('div', { className: 'stat-card small' },
              h('div', { className: 'label' }, '消息前后'),
              h('div', { className: 'value small' },
                String(snapshot.compression?.lastMessagesBefore || 0) + ' → ' + String(snapshot.compression?.lastMessagesAfter || 0)),
            ),
          ),
        ));

        wrap.appendChild(renderPromptCard(
          'Compression Summary',
          snapshot.compression?.lastSummary,
          '本次没有生成 summary，可能未触发压缩，或压缩走了无 summary 的降级路径。',
        ));
        wrap.appendChild(h('div', { className: 'debug-grid' },
          renderPreviewCard('压缩前消息预览', snapshot.compression?.beforePreview || [], '暂无压缩前预览'),
          renderPreviewCard('压缩后消息预览', snapshot.compression?.afterPreview || [], '暂无压缩后预览'),
        ));
      } catch (e) {
        wrap.innerHTML = '';
        const message = e && e.message ? e.message : String(e);
        if (message.startsWith('404:')) {
          wrap.appendChild(h('div', { className: 'card' },
            h('div', { className: 'empty' },
              h('div', { className: 'icon' }, '🧪'),
              '这个 session 还没有调试快照。先在聊天页发一条消息。',
            ),
          ));
          return;
        }
        wrap.appendChild(h('div', { className: 'card' },
          h('div', { className: 'error-block' }, '加载 Agent 调试数据失败: ' + message),
        ));
      }
    }

    return h('div', { className: 'view' },
      ...viewHeader('Agent 调试', '查看最近一次请求的 prompt 组合、memory/learning 注入和 compression 结果'),
      h('div', { className: 'card' },
        h('div', { className: 'row', style: { flexWrap: 'wrap' } },
          sessionInput,
          h('button', { className: 'btn sm', onClick: load }, '刷新'),
          h('button', {
            className: 'btn sm',
            onClick: () => {
              sessionInput.value = sessionId || '';
              load();
            },
          }, '当前会话'),
        ),
      ),
      wrap,
    );
  }
`;
