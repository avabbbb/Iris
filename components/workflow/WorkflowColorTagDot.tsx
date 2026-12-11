import { workflowTagSwatch } from './nodeColorTags';

/**
 * 颜色标签小圆点：节点标题图标前、图层栏图层名前共用这一个（6px、标签原色、无描边）。
 * 取代原来画在节点顶部的 3px inset 彩色顶边——那条边难看，且悬停 / 选中时会被其它 box-shadow 盖掉。
 */
export function WorkflowColorTagDot({ tag, language = 'zho', className = '' }: { tag?: string | null; language?: string; className?: string }) {
  const swatch = workflowTagSwatch(tag);
  if (!swatch) return null;
  const label = language === 'en' ? `Color tag: ${swatch.en}` : `颜色标签：${swatch.zho}`;
  return (
    <span
      className={`workflow-node__color-dot${className ? ' ' + className : ''}`}
      role="img"
      aria-label={label}
      title={label}
      data-testid="workflow-node-color-dot"
      data-tag={swatch.id}
      style={{ backgroundColor: swatch.color }}
    />
  );
}
