import { Text, View, type JSX } from "nsh";
import { Dialog, Sheet } from "nsh/base";
import { palette, RADIUS } from "../theme";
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
  tone?: "default" | "danger";
  size?: "sm" | "md" | "lg";
  closeOnBackdropClick?: boolean;
  onClose?: () => void;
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
  return (
    <Dialog
      open={props.open}
      role={props.tone === "danger" ? "alertdialog" : "dialog"}
      accessibilityLabel={props.title}
      accessibilityDescription={props.subtitle}
      closeOnBackdropPress={props.closeOnBackdropClick ?? true}
      autoFocus={true}
      onClose={() => props.restoreFocus?.()}
      closeOnEscape={true}
      animation="fade"
      testID={props.testID}
      onOpenChange={(e) => {
        if (!e.open) props.onClose?.();
      }}
      backdropStyle={{
        backgroundColor: palette().backdrop,
      }}
      style={modalStyle(maxWidth)}
    >
      <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
        <View style={{ flex: 1, gap: 4 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={{ fontSize: 16, fontWeight: "600", color: palette().ink }}>{props.title}</Text>
            <If when={Boolean(props.badgeText)}>
              <View
                style={{
                  borderRadius: RADIUS.tag,
                  borderWidth: 1,
                  borderColor: palette().border,
                  paddingHorizontal: 6,
                  paddingVertical: 2,
                }}
              >
                <Text style={{ fontSize: 11, color: palette().inkMuted }}>{props.badgeText}</Text>
              </View>
            </If>
          </View>
          <If when={Boolean(props.subtitle)}>
            <Text style={{ fontSize: 13, color: palette().inkMuted }}>{props.subtitle}</Text>
          </If>
        </View>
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

      <View style={{ gap: 10 }}>{props.children}</View>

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

  return (
    <Sheet
      open={props.open}
      side={side}
      closeOnBackdropPress={props.closeOnBackdropClick ?? true}
      autoFocus={true}
      closeOnEscape={true}
      closeOnSwipe={side === "bottom"}
      accessibilityLabel={props.title ?? "Sheet"}
      testID={props.testID}
      onOpenChange={(e) => {
        if (!e.open) props.onClose?.();
      }}
      backdropStyle={{
        backgroundColor: palette().backdrop,
      }}
      popupStyle={{
        width: isHorizontal ? 380 : "100%",
        maxWidth: isHorizontal ? "90%" : "100%",
        backgroundColor: palette().surface,
        borderTopLeftRadius: side === "right" || side === "bottom" ? RADIUS.dialog : 0,
        borderTopRightRadius: side === "left" || side === "bottom" ? RADIUS.dialog : 0,
        borderBottomLeftRadius: side === "right" ? RADIUS.dialog : 0,
        borderBottomRightRadius: side === "left" ? RADIUS.dialog : 0,
        borderWidth: 1,
        borderColor: palette().border,
        padding: 20,
        gap: 14,
      }}
      footer={props.footer}
    >
      <View style={{ flex: 1, gap: 14 }}>
        <If when={Boolean(props.title) || Boolean(props.onClose)}>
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
            <Text style={{ fontSize: 16, fontWeight: "600", color: palette().ink }}>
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
    </Sheet>
  );
}

export function modalStyle(maxWidth: number) {
  return {
    width: "92%",
    maxWidth,
    maxHeight: "84%",
    alignSelf: "center",
    marginHorizontal: "auto",
    marginVertical: "auto",
    backgroundColor: palette().surface,
    borderRadius: RADIUS.dialog,
    borderWidth: 1,
    borderColor: palette().border,
    padding: 20,
    gap: 14,
  } as const;
}
