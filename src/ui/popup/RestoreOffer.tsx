import type { GroupRestoreOffer } from "../../core";
import { Button } from "../components/Button";
import { IconClose } from "../icons";

/**
 * After a reinstall the tab groups SplitSession left behind stand for containers that are gone: one quiet row offers to
 * bring them back (name, colour and tabs; the logins cannot come back). "x" says no for good.
 */
export const RestoreOffer = ({
  offer,
  busy,
  onRestore,
  onDismiss,
}: {
  offer: GroupRestoreOffer;
  busy: boolean;
  onRestore(): void;
  onDismiss(): void;
}) => {
  const many = offer.groups !== 1;
  return (
    <section
      class="popup__offer"
      aria-label="Containers from an earlier install"
      data-testid="group-restore-offer"
    >
      <p class="popup__offertext">
        {__ZH__ ? (
          `检测到旧版留下的 ${offer.groups} 个标签组，是否恢复为容器并转移其中的标签页？`
        ) : (
          <>
            Found {many ? `${offer.groups} tab groups` : "1 tab group"} from an
            earlier install. Restore{" "}
            {many ? "them as containers" : "it as a container"}?
          </>
        )}
      </p>
      <Button
        small
        variant="primary"
        disabled={busy}
        onClick={onRestore}
        title={
          __ZH__
            ? "将旧标签组恢复为容器，并转移其中的标签页"
            : "Make a container of each group and put its tabs in it"
        }
      >
        {__ZH__ ? "恢复并转移" : "Restore"}
      </Button>
      <Button
        small
        variant="ghost"
        icon
        disabled={busy}
        aria-label={__ZH__ ? "忽略" : "Dismiss"}
        title={__ZH__ ? "忽略" : "Dismiss"}
        onClick={onDismiss}
      >
        <IconClose />
      </Button>
    </section>
  );
};
