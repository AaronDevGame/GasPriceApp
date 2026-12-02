import { useIsFocused } from 'expo-router';
import { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, useWindowDimensions } from 'react-native';

import type { RefreshableScrollViewProps } from './refreshable-scroll-view';
import { useTheme } from '@/hooks/use-theme';
import { WebHeaderBackground, WebHeaderText } from '@/constants/theme';
import { useRefreshIndicator } from '@/hooks/use-refresh-indicator';
import { attachPullToRefresh, pullRefreshThreshold, refreshHoldDistance } from '@/scroll/pull-to-refresh';
import classes from './refreshable-scroll-view.module.css';

export function RefreshableScrollView({ refreshing, onRefresh, refreshEnabled = true, lightBackground = false, children, ref, ...props }: RefreshableScrollViewProps) {
  const { width } = useWindowDimensions();
  const desktop = width >= 900;
  const focused = useIsFocused();
  const scroll = useRef<ScrollView>(null);
  const scrollbar = useRef<HTMLInputElement>(null);
  const showScrollbar = desktop && focused && props.showsVerticalScrollIndicator !== false;
  useImperativeHandle(ref, () => scroll.current!, []);
  const [pull, setPull] = useState({ distance: 0, pulling: false });
  const [busy, setBusy] = useState(false);
  const active = useRefreshIndicator(busy || refreshing);
  const latest = useRef({ refreshing: active, onRefresh, refreshEnabled });
  const theme = useTheme();
  const indicatorColor = lightBackground ? WebHeaderText : theme.text;
  const indicatorBackground = lightBackground ? WebHeaderBackground : theme.backgroundElement;
  useEffect(() => { latest.current = { refreshing: active, onRefresh, refreshEnabled }; }, [active, onRefresh, refreshEnabled]);
  useEffect(() => {
    const node = scroll.current?.getScrollableNode();
    if (!(node instanceof HTMLElement)) return;
    return attachPullToRefresh(node, {
      canRefresh: () => latest.current.refreshEnabled && !latest.current.refreshing,
      onRefresh: () => latest.current.onRefresh(),
      onPull: (distance, pulling) => setPull({ distance, pulling }),
      onBusy: setBusy,
    });
  }, []);
  useEffect(() => {
    const node = scroll.current?.getScrollableNode();
    const control = scrollbar.current;
    if (!(node instanceof HTMLElement) || !control) return;

    const syncScrollbar = () => {
      const max = node.scrollHeight - node.clientHeight;
      control.hidden = max <= 0;
      control.max = String(Math.max(0, max));
      control.value = String(node.scrollTop);
      control.style.setProperty('--scrollbar-thumb-length', `${100 * node.clientHeight / Math.max(1, node.scrollHeight)}%`);
    };

    const observer = new ResizeObserver(syncScrollbar);
    observer.observe(node);
    if (node.firstElementChild) observer.observe(node.firstElementChild);
    node.addEventListener('scroll', syncScrollbar, { passive: true });
    syncScrollbar();
    return () => {
      observer.disconnect();
      node.removeEventListener('scroll', syncScrollbar);
    };
  }, [showScrollbar]);
  // Pull gestures and foreground refreshes share the same top indicator.
  const pulling = !desktop && pull.pulling && !active;
  const offset = desktop ? 0 : active ? refreshHoldDistance : pull.distance;
  const ready = pull.distance >= pullRefreshThreshold;
  const visible = offset > 0;
  return <div className={classes.container} style={{ backgroundColor: lightBackground ? WebHeaderBackground : theme.background }}>
    {!desktop && <div className={classes.indicator} data-pulling={pulling} aria-hidden={!visible}
      style={{ transform: `translate3d(-50%, ${offset - refreshHoldDistance}px, 0)`, color: indicatorColor,
        backgroundColor: indicatorBackground }}>
      {active ? <ActivityIndicator size="small" color={indicatorColor} /> :
        <span className={classes.arrow} aria-hidden="true" style={{ transform: `rotate(${ready ? 180 : 0}deg)` }}>↓</span>}
      <span className={classes.screenReaderOnly} role="status" aria-live="polite">
        {active ? 'Refreshing…' : ready ? 'Release to refresh' : 'Pull down to refresh'}
      </span>
    </div>}
    <div className={classes.content}>
      <ScrollView {...props} ref={scroll}
        showsVerticalScrollIndicator={desktop ? false : props.showsVerticalScrollIndicator}>{children}</ScrollView>
    </div>
    {showScrollbar &&
      <input ref={scrollbar} className={classes.scrollbar} type="range" min={0} step={1}
        aria-label="Vertical page scroll" aria-orientation="vertical" hidden onInput={event => {
          const node = scroll.current?.getScrollableNode();
          if (node instanceof HTMLElement) node.scrollTop = event.currentTarget.valueAsNumber;
        }} />}
  </div>;
}
