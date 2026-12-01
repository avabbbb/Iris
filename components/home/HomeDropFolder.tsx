// 首页拖放目标的立体文件夹插画（参考 Inspora file-upload-card，登记见 docs/design/references.md）：
// 后片带标签页、两张素材纸夹在中间、前片在最前。静止时素材收在文件夹里；拖着文件经过（active）时素材抽出上浮、
// 前片微微后仰，预览卡描一圈强调色边缘高光（CSS 在 styles/projectHome.css）。纯展示，松手仍走首页现有的 importFiles。
// 减弱动效时没有过渡与浮动，只换静态姿态。只用 --isl-* token。

export function HomeDropFolder({ active }: { active: boolean }) {
  return (
    <svg className={'iris-home__dropfolder'} data-active={active ? 'true' : 'false'} data-testid={'home-drop-folder'} viewBox={'0 0 120 92'} aria-hidden={'true'} focusable={'false'}>
      <path className={'iris-home__dropfolder-back'} d={'M8 14a6 6 0 0 1 6-6h28l8 8h56a6 6 0 0 1 6 6v58a6 6 0 0 1-6 6H14a6 6 0 0 1-6-6z'} />
      <g className={'iris-home__dropfolder-sheet is-b'}>
        <rect x={'28'} y={'18'} width={'46'} height={'40'} rx={'4'} />
        <path d={'M34 50l9-10 7 7 5-5 10 8'} />
      </g>
      <g className={'iris-home__dropfolder-sheet is-a'}>
        <rect x={'46'} y={'14'} width={'46'} height={'40'} rx={'4'} />
        <circle cx={'57'} cy={'26'} r={'3.5'} />
        <path d={'M52 46l10-11 8 8 6-6 10 9'} />
      </g>
      <path className={'iris-home__dropfolder-front'} d={'M8 36a6 6 0 0 1 6-6h92a6 6 0 0 1 6 6v44a6 6 0 0 1-6 6H14a6 6 0 0 1-6-6z'} />
      <path className={'iris-home__dropfolder-lip'} d={'M14 36h92'} />
    </svg>
  );
}
