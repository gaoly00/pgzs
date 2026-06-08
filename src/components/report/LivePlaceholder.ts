/**
 * LivePlaceholder — TipTap 扩展
 *
 * 文档存 {{key}}（不变），装饰层渲染为当前值。
 * 数据变 → 更新值映射 → 触发重绘 → 显示新值，无文档改动。
 */
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

const PH_REGEX = /\{\{([\w一-鿿]+)\}\}/g;

export const LivePlaceholder = Extension.create({
    name: 'livePlaceholder',

    addStorage() {
        return { values: {} as Record<string, string | number | null> };
    },

    addCommands() {
        const storage = this.storage;
        return {
            /** 更新值映射并触发重绘 */
            livePHResolve:
                (vals?: Record<string, string | number | null>) =>
                ({ tr, dispatch }) => {
                    if (vals) storage.values = { ...storage.values, ...vals };
                    if (dispatch) dispatch(tr.setMeta('livePHRefresh', Date.now()));
                    return true;
                },
        };
    },

    addProseMirrorPlugins() {
        const storage = this.storage;

        return [
            new Plugin({
                key: new PluginKey('livePlaceholder'),
                state: {
                    init(_, { doc }) {
                        return buildDecos(doc, storage.values);
                    },
                    apply(tr, old, _oldSt, newSt) {
                        // docChanged 或手动触发时重建装饰
                        if (tr.docChanged || tr.getMeta('livePHRefresh')) {
                            return buildDecos(newSt.doc, storage.values);
                        }
                        return old;
                    },
                },
                props: {
                    decorations(state) {
                        return this.getState(state);
                    },
                },
            }),
        ];
    },
});

function buildDecos(doc: any, values: Record<string, string | number | null>): DecorationSet {
    const decos: Decoration[] = [];
    doc.descendants((node: any, pos: number) => {
        if (!node.isText) return;
        const text: string = node.text || '';
        PH_REGEX.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = PH_REGEX.exec(text)) !== null) {
            const key = m[1];
            const val = values[key];
            if (val === null || val === undefined || val === '') continue;
            const from = pos + m.index;
            const to = from + m[0].length;
            const display = typeof val === 'number' ? val.toLocaleString('zh-CN') : String(val);

            // widget: 在 {{key}} 前面插入显示值 span
            decos.push(Decoration.widget(from, () => {
                const s = document.createElement('span');
                s.textContent = display;
                s.className = 'live-ph-value';
                s.title = `{{${key}}}`;
                return s;
            }, { side: 0 }));

            // inline: 隐藏 {{key}} 原文
            decos.push(Decoration.inline(from, to, { style: 'display: none;' }));
        }
    });
    return DecorationSet.create(doc, decos);
}
