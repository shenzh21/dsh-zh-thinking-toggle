window.__ModuleLoader__.load({
  id: 'dsh-zh-thinking-toggle',
  factory(require) {
    var module = { exports: {} };
    var exports = module.exports;
    const React = require('react');
    const h = React.createElement;

    const NS = 'dsh-zh-thinking-toggle';
    const SLOT_ID = 'zh-thinking-toggle';
    const PROJECTION_KEY = 'zh-thinking-toggle';
    const COMMAND_NAME = 'zh-thinking';

    const zh = {
      label: '本对话中文思考',
      'aria.label': '本对话中文思考',
      'title.on': '已开启 — 点击关闭本对话的中文思考（只约束内部推理，不改变回复语言）',
      'title.off': '已关闭 — 点击开启本对话的中文思考（只约束内部推理，不改变回复语言）',
      hint: '仅当前对话生效；新对话默认关闭，状态随该对话保存',
      pending: '正在切换中文思考…',
      'pending.short': '切换中…',
      failed: '切换失败',
      unknown: '找不到 /zh-thinking 命令',
    };

    const en = {
      label: 'This chat: Chinese thinking',
      'aria.label': 'Chinese thinking for this conversation',
      'title.on': 'On — click to turn off Chinese reasoning for this chat (reply language unchanged)',
      'title.off': 'Off — click to turn on Chinese reasoning for this chat (reply language unchanged)',
      hint: 'Applies only to this conversation. Off by default; the choice is stored with this conversation.',
      pending: 'Switching Chinese thinking…',
      'pending.short': 'Switching…',
      failed: 'Switch failed',
      unknown: 'The /zh-thinking command was not found',
    };

    function textOf(t, key, fallback) {
      try {
        const value = typeof t === 'function' ? t(key) : undefined;
        return typeof value === 'string' && value !== '' && value !== key ? value : fallback;
      } catch {
        return fallback;
      }
    }

    /**
     * The switch runs the normal `/zh-thinking on|off` command so the Host can
     * persist it as command/run + command/done events. Those two successful
     * switch receipts render nothing here — the switch state is the feedback,
     * and the user asked not to add a command-result row to the chat.
     *
     * Explicit `/zh-thinking status`, a bare `/zh-thinking`, and all errors
     * still render a compact feedback line so the command remains diagnosable.
     */
    function CommandFeedbackRow(props) {
      const node = props && props.node;
      if (!node || node.outcome === null || node.outcome === undefined) return null;
      const outcome = node.outcome;
      const args = typeof node.args === 'string' ? node.args.trim().toLowerCase() : '';
      const quietReceipt = outcome.kind === 'success' && (args === 'on' || args === 'off');
      if (quietReceipt) return null;
      const fallback = outcome.kind === 'error' ? '切换失败' : '';
      const text = typeof outcome.text === 'string' && outcome.text.trim() !== ''
        ? outcome.text
        : fallback;
      if (text === '') return null;
      const isError = outcome.kind === 'error';
      return h(
        'div',
        {
          role: isError ? 'alert' : 'status',
          style: {
            display: 'flex',
            alignItems: 'baseline',
            gap: 6,
            padding: '4px 2px',
            color: isError
              ? 'var(--dsw-alias-state-error-primary)'
              : 'var(--dsw-alias-label-secondary)',
            fontSize: 13,
            lineHeight: '20px',
          },
        },
        h('span', { 'aria-hidden': true, style: { opacity: 0.65, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' } }, '>_'),
        h('span', { style: { fontWeight: 500, flex: '0 0 auto' } }, COMMAND_NAME),
        h('span', { 'aria-hidden': true, style: { opacity: 0.6 } }, '·'),
        h('span', { style: { minWidth: 0, overflowWrap: 'anywhere' } }, text),
      );
    }

    function ThinkingToggle(props) {
      const { useProjection, setThinking } = props;
      const projection = useProjection(PROJECTION_KEY);
      const [hovered, setHovered] = React.useState(false);
      const [focused, setFocused] = React.useState(false);
      const [busy, setBusy] = React.useState(false);
      const [error, setError] = React.useState(null);
      const alive = React.useRef(true);

      React.useEffect(() => {
        alive.current = true;
        return () => {
          alive.current = false;
        };
      }, []);

      React.useEffect(() => {
        setError(null);
      }, [props.sessionId]);

      if (projection === undefined || projection === null) return null;

      const on = projection.enabled === true;
      const pending = projection.pending !== null && projection.pending !== undefined;
      const disabled = busy || pending;
      const t = props.t;
      const label = textOf(t, 'label', '中文思考');
      const ariaLabel = textOf(t, 'aria.label', '中文思考（仅当前对话）');
      const hint = textOf(t, 'hint', '仅当前对话生效；新对话默认关闭，状态随该对话保存');
      const stateTitle = textOf(t, on ? 'title.on' : 'title.off', on ? '已开启' : '已关闭');
      const pendingText = textOf(t, 'pending', '正在切换中文思考…');
      const pendingShort = textOf(t, 'pending.short', '切换中…');
      const failedText = textOf(t, 'failed', '切换失败');
      const unknownText = textOf(t, 'unknown', '找不到 /zh-thinking 命令');
      const title = disabled && pending ? pendingText : `${stateTitle}\n${hint}`;
      const displayLabel = disabled ? pendingShort : label;
      const errorDetail = error === null ? null : `${failedText}：${error}`;

      const onClick = () => {
        if (disabled) return;
        setBusy(true);
        setError(null);
        Promise.resolve()
          .then(() => setThinking(!on))
          .then(
            (failure) => {
              if (!alive.current) return;
              if (failure) setError(String(failure));
              else setError(null);
            },
            (reason) => {
              if (!alive.current) return;
              setError(reason instanceof Error ? reason.message : String(reason));
            },
          )
          .then(() => {
            if (alive.current) setBusy(false);
          });
      };

      const track = {
        position: 'relative',
        display: 'inline-block',
        width: 24,
        height: 14,
        flex: '0 0 auto',
        borderRadius: 999,
        background: on
          ? 'var(--dsw-alias-brand-primary, #315efb)'
          : 'var(--dsw-alias-border-l2, #b8bec8)',
        transition: 'background 160ms ease',
      };

      const knob = {
        position: 'absolute',
        top: 2,
        left: 2,
        width: 10,
        height: 10,
        borderRadius: 999,
        background: 'var(--dsw-alias-bg-base, #ffffff)',
        transform: on ? 'translateX(10px)' : 'translateX(0)',
        transition: 'transform 160ms ease',
      };

      const button = h(
        'button',
        {
          type: 'button',
          role: 'switch',
          'aria-checked': on,
          'aria-label': ariaLabel,
          'aria-busy': disabled,
          'aria-disabled': disabled,
          title,
          onClick,
          onMouseEnter: () => setHovered(true),
          onMouseLeave: () => setHovered(false),
          onFocus: (event) => {
            try {
              setFocused(event.currentTarget.matches(':focus-visible'))
            } catch {
              setFocused(true)
            }
          },
          onBlur: () => setFocused(false),
          style: {
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            height: 28,
            minWidth: 0,
            padding: '0 9px 0 8px',
            border: `1px solid ${
              on
                ? 'var(--dsw-alias-brand-primary)'
                : hovered || focused
                  ? 'var(--dsw-alias-border-l2)'
                  : 'var(--dsw-alias-border-l1)'
            }`,
            borderRadius: 999,
            background: on
              ? 'color-mix(in srgb, var(--dsw-alias-brand-primary) 11%, transparent)'
              : hovered
                ? 'var(--dsw-alias-bg-layer-2)'
                : 'transparent',
            color: on
              ? 'var(--dsw-alias-brand-primary)'
              : 'var(--dsw-alias-label-secondary)',
            fontFamily: 'inherit',
            fontSize: 13,
            fontWeight: 500,
            lineHeight: '20px',
            whiteSpace: 'nowrap',
            cursor: disabled ? 'progress' : 'pointer',
            opacity: disabled ? 0.62 : 1,
            outline: focused ? '2px solid var(--dsw-alias-brand-primary)' : 'none',
            outlineOffset: 2,
            transition: 'background 140ms ease, border-color 140ms ease, color 140ms ease',
          },
        },
        h('span', { 'aria-hidden': true, style: track }, h('span', { style: knob })),
        h('span', { style: { minWidth: 0 } }, displayLabel),
      );

      return h(
        'span',
        {
          style: {
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            minWidth: 0,
          },
        },
        button,
        errorDetail === null
          ? null
          : h(
              'span',
              {
                role: 'alert',
                title: errorDetail,
                'aria-label': errorDetail,
                style: {
                  color: 'var(--dsw-alias-state-error-primary)',
                  fontSize: 12,
                  lineHeight: '18px',
                  whiteSpace: 'nowrap',
                  maxWidth: 260,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                },
              },
              errorDetail,
            ),
      );
    }

    function apply(ctx) {
      ctx.effect(
        () => ctx.locale.register(NS, { zh, en }),
        'dsh-zh-thinking-toggle: dictionaries',
      );

      ctx.effect(
        () =>
          ctx.slots.inject('conversation.input.left', () =>
            ctx.slots.register(
              {
                name: 'conversation.input.left',
                id: SLOT_ID,
                order: 20,
                locale: NS,
                inject: (sessionId) => ({
                  sessionId: String(sessionId),
                  setThinking: async (next) => {
                    const line = `/${COMMAND_NAME} ${next === true ? 'on' : 'off'}`;
                    try {
                      const result = await ctx.remote.commands.execute(String(sessionId), line, []);
                      if (result === undefined || result === null) {
                        return textOf(ctx.locale.bind(NS), 'unknown', '找不到 /zh-thinking 命令');
                      }
                      if (result.ok === false) {
                        return `${result.error?.message ?? 'command failed'} (${result.error?.code ?? 'unknown'})`;
                      }
                      if (result.value === undefined) {
                        return textOf(ctx.locale.bind(NS), 'unknown', '找不到 /zh-thinking 命令');
                      }
                      const execution = result.value;
                      if (execution && execution.result && execution.result.kind === 'error') {
                        return execution.result.text ?? 'command failed';
                      }
                      return null;
                    } catch (reason) {
                      return reason instanceof Error ? reason.message : String(reason);
                    }
                  },
                }),
              },
              ThinkingToggle,
            ),
          ),
        'dsh-zh-thinking-toggle: composer switch',
      );

      // Hide only this plugin's successful switch receipts. `status` and errors
      // keep a compact visible feedback line; other commands are untouched.
      // The durable command/run + command/done events still drive the
      // projection and remain visible in the session log.
      ctx.effect(
        () =>
          ctx.slots.inject('conversation.chat.commandview', () =>
            ctx.slots.register(
              {
                name: 'conversation.chat.commandview',
                key: COMMAND_NAME,
              },
              CommandFeedbackRow,
            ),
          ),
        'dsh-zh-thinking-toggle: quiet switch receipts, visible status/errors',
      );
    }

    exports.inject = ['slots', 'remote', 'remote.commands', 'locale'];
    exports.apply = apply;
    return module.exports;
  },
});
