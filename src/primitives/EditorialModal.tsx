import { motionAllowed, motionFadeAllowed, createSpringMotion, SPRING } from "../motion";
import { overlayShadow } from "../theme/overlay";
import { droneThemePreset } from "../theme";
import { cleanup, effect, Text, View, type JSX } from "nsh";
import { Dialog, Sheet } from "nsh/base";
import { floatingSolid, palette, RADIUS, surfaceProps, TYPOGRAPHY } from "../theme";
import { V2Button } from "./V2Button";

export interface EditorialModalAction {
  id: string;
  label: string;
  variant?: "primary" | "secondary" | "ghost" | "destructive";
  disabled?: boolean;
  onPress: () => void;
}

export interface EditorialModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  badgeText?: string;
  badgeTestID?: string;
  tone?: "default" | "danger";
  size?: "sm" | "md" | "lg";
  maxHeight?: number | `${number}%`;
  closeOnBackdropClick?: boolean;
  closeOnEscape?: boolean;
  animation?: "fade" | "none";
  onClose?: () => void;
  closeTestID?: string;
  backdropTestID?: string;
  headerTrailing?: JSX.Element;
  restoreFocus?: () => void;
  actions?: readonly EditorialModalAction[];
  footer?: JSX.Element;
  testID?: string;
  children?: JSX.Element;
}

const MODAL_MAX_WIDTH: Record<NonNullable<EditorialModalProps["size"]>, number> = {
  sm: 400,
  md: 520,
  lg: 680,
};

/**
 * Centered Top-Layer editorial modal built on `nsh/base` `<Dialog>`.
 * Enforces `RADIUS.dialog` (18px), 1px hairline border, single header & footer.
 */
export function EditorialModal(props: EditorialModalProps) {
  const maxWidth = MODAL_MAX_WIDTH[props.size ?? "md"];
  const enter = createSpringMotion({ translateY: 0, scale: 1 });
  const move = () => droneThemePreset() === "warm-alabaster" && motionAllowed() && props.animation !== "none";
  let wasOpen = false;
  let enterEpoch = 0;
  let needsReset = false;
  effect(() => {
    const open = props.open !== false;
    const canMove = move();
    if (open && !wasOpen && canMove) {
      const epoch = ++enterEpoch;
      needsReset = true;
      void enter.play({ keyframes: { translateY: [4], scale: [0.97] }, duration: 0 }).then(() => {
        if (epoch !== enterEpoch || !wasOpen || !move()) return;
        needsReset = false;
        void enter.play({ keyframes: { translateY: [0], scale: [1] }, spring: SPRING.settle });
      });
    } else if (!open || !canMove) {
      enterEpoch += 1;
      if (needsReset) {
        needsReset = false;
        void enter.play({ keyframes: { translateY: [0], scale: [1] }, duration: 0 });
      }
    }
    wasOpen = open;
    cleanup(() => { enterEpoch += 1; });
  });
  return (
    <Dialog
      open={props.open}
      role={props.tone === "danger" ? "alertdialog" : "dialog"}
      accessibilityLabel={props.title}
      accessibilityDescription={props.subtitle}
      closeOnBackdropPress={props.closeOnBackdropClick ?? true}
      autoFocus={true}
      onClose={() => props.restoreFocus?.()}
      closeOnEscape={props.closeOnEscape ?? true}
      animation={motionFadeAllowed() ? props.animation ?? "fade" : "none"}
      testID={props.testID}
      backdropTestID={props.backdropTestID}
      onOpenChange={(e) => {
        if (!e.open) props.onClose?.();
      }}
      backdropStyle={{
        backgroundColor: palette().backdrop,
      }}
      style={move() ? { ...modalStyle(maxWidth, props.maxHeight), transform: [{ translateY: enter.translateY }, { scale: enter.scale }] } : modalStyle(maxWidth, props.maxHeight)}
    >
      <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 12, flexShrink: 0 }}>
        <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, minWidth: 0 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.lg, fontWeight: "600", color: palette().ink, flexShrink: 1, minWidth: 0, numberOfLines: 2, textOverflow: "ellipsis" }}>{props.title}</Text>
            <If when={Boolean(props.badgeText)}>
              <View
                style={{
                  borderRadius: RADIUS.tag,
                  borderWidth: 1,
                  borderColor: palette().border,
                  paddingHorizontal: 6,
                  paddingVertical: 2,
                  flexShrink: 0,
                }}
              >
                <Text testID={props.badgeTestID} style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>{props.badgeText}</Text>
              </View>
            </If>
          </View>
          <If when={Boolean(props.subtitle)}>
            <Text style={{ fontSize: 13, color: palette().inkMuted }}>{props.subtitle}</Text>
          </If>
        </View>
        <If when={Boolean(props.headerTrailing)}>
          {props.headerTrailing}
        </If>
        <If when={!props.headerTrailing && Boolean(props.onClose)}>
          <V2Button
            testID={props.closeTestID}
            variant="ghost"
            size="xs"
            accessibilityLabel="Close"
            onPress={() => props.onClose?.()}
          >
            ✕
          </V2Button>
        </If>
      </View>

      <View style={{ flex: 1, minHeight: 0, gap: 10 }}>{props.children}</View>

      <If when={Boolean(props.footer) || Boolean(props.actions && props.actions.length > 0)}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "flex-end",
            gap: 8,
            paddingTop: 10,
            borderTopWidth: 1,
            borderTopColor: palette().border,
            flexShrink: 0,
          }}
        >
          {props.footer}
          <Each of={props.actions ?? []} key={(a) => a.id}>
            {(action) => (
              <V2Button
                variant={action().variant ?? "secondary"}
                size="sm"
                disabled={action().disabled}
                onPress={action().onPress}
              >
                {action().label}
              </V2Button>
            )}
          </Each>
        </View>
      </If>
    </Dialog>
  );
}

export interface EditorialSheetProps {
  open: boolean;
  title?: string;
  side?: "right" | "bottom" | "left";
  closeOnBackdropClick?: boolean;
  onClose?: () => void;
  hideHeader?: boolean;
  padding?: number;
  width?: number | `${number}%`;
  maxWidth?: number | `${number}%`;
  height?: number | `${number}%`;
  /** Render inside the parent container instead of a top-level portal (e.g. desktop mobile preview bezel). */
  contained?: boolean;
  footer?: JSX.Element;
  testID?: string;
  children?: JSX.Element;
}

/**
 * Full-height / bottom editorial sheet built on `nsh/base` `<Sheet>`.
 * Enforces `RADIUS.dialog` (18px) and Quiet Monochrome 1px hairline separation.
 */
export function EditorialSheet(props: EditorialSheetProps) {
  const side = props.side ?? "right";
  const isHorizontal = side === "left" || side === "right";
  const panelStyle = () => ({
    ...floatingSolid(),
    width: props.width ?? (isHorizontal ? 380 : "100%"),
    maxWidth: props.maxWidth ?? (isHorizontal ? "90%" : "100%"),
    ...(props.height !== undefined ? { height: props.height } : isHorizontal ? { height: "100%" as const } : {}),
    borderTopLeftRadius: side === "right" || side === "bottom" ? RADIUS.dialog : 0,
    borderTopRightRadius: side === "left" || side === "bottom" ? RADIUS.dialog : 0,
    borderBottomLeftRadius: side === "right" ? RADIUS.dialog : 0,
    borderBottomRightRadius: side === "left" ? RADIUS.dialog : 0,
    borderWidth: 1,
    padding: props.padding ?? 20,
    gap: props.hideHeader ? 0 : 14,
  });

  const renderInner = () => (
    <View testID={props.open ? props.testID : undefined} style={{ flex: 1, gap: props.hideHeader ? 0 : 14 }}>
      <If when={!props.hideHeader && (Boolean(props.title) || Boolean(props.onClose))}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            paddingBottom: 10,
            borderBottomWidth: 1,
            borderBottomColor: palette().border,
          }}
        >
          <Text style={{ flex: 1, minWidth: 0, fontSize: 16, fontWeight: "600", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
            {props.title ?? ""}
          </Text>
          <If when={Boolean(props.onClose)}>
            <V2Button
              variant="ghost"
              size="xs"
              accessibilityLabel="Close"
              onPress={() => props.onClose?.()}
            >
              ✕
            </V2Button>
          </If>
        </View>
      </If>
      {props.children}
    </View>
  );

  if (props.contained) {
    return (
      <If when={props.open}>
        <View
          testID={props.testID ? `${props.testID}-contained` : undefined}
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            zIndex: 40,
            flexDirection: isHorizontal ? "row" : "column",
            justifyContent: side === "left" ? "flex-start" : "flex-end",
          }}
        >
          <View
            role="button"
            accessibilityLabel="Close"
            onPress={() => {
              if (props.closeOnBackdropClick ?? true) props.onClose?.();
            }}
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              backgroundColor: palette().backdrop,
            }}
          />
          <View style={{ ...panelStyle(), overflow: "hidden", zIndex: 1 }}>
            {renderInner()}
            <If when={Boolean(props.footer)}>{props.footer}</If>
          </View>
        </View>
      </If>
    );
  }

  return (
    <Sheet
      open={props.open}
      side={side}
      closeOnBackdropPress={props.closeOnBackdropClick ?? true}
      autoFocus={true}
      closeOnEscape={true}
      closeOnSwipe={side === "bottom"}
      accessibilityLabel={props.title ?? "Sheet"}
      onOpenChange={(e) => {
        if (!e.open) props.onClose?.();
      }}
      backdropStyle={{
        backgroundColor: palette().backdrop,
      }}
      popupStyle={panelStyle()}
      footer={props.footer}
    >
      {renderInner()}
    </Sheet>
  );
}

export function modalStyle(maxWidth: number, maxHeight: number | `${number}%` = "84%") {
  return {
    // motion-audit: static-glass desktop centered dialog (opacity-only fade, locked by presets.test.ts)
    ...surfaceProps("floating"),
    ...overlayShadow(),
    width: "92%",
    maxWidth,
    maxHeight,
    minHeight: 0,
    alignSelf: "center",
    marginHorizontal: "auto",
    marginVertical: "auto",
    borderRadius: RADIUS.dialog,
    borderWidth: 1,
    padding: 20,
    gap: 14,
  } as const;
}
