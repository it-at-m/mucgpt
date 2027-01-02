import { type ReactNode } from "react";
import {
    Body1,
    Body1Strong,
    Caption1,
    Dialog,
    DialogActions,
    DialogBody,
    DialogContent,
    DialogSurface,
    DialogTitle,
    Link,
    makeStyles
} from "@fluentui/react-components";
import { Dismiss24Regular } from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";

import { useConfigContext } from "../../context/ConfigContext";
import { Button } from "../../ui/Button";
import backdropStyles from "../../ui/dialogBackdrop.module.css";
import styles from "./TermsOfUseDialog.module.css";

const useStyles = makeStyles({
    surface: {
        maxWidth: "var(--readableContentWidth)"
    }
});

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
    <section>
        <Body1Strong as="h3" block>
            {title}
        </Body1Strong>
        <Body1 as="p" block>
            {children}
        </Body1>
    </section>
);

/** Without a configured address the text stays readable, just not clickable. */
const ExternalLink = ({ href, children }: { href?: string; children: ReactNode }) =>
    href ? (
        <Link inline href={href} target="_blank" rel="noopener noreferrer">
            {children}
        </Link>
    ) : (
        children
    );

const MailLink = ({ href }: { href: string }) => (
    <Link inline href={href}>
        {href.replace(/^mailto:/, "").split("?")[0]}
    </Link>
);

interface Props {
    open: boolean;
    /** Makes the dialog blocking: it can only be left by accepting. */
    onAccept?: () => void;
    onClose?: () => void;
}

/** Shows the terms of use, either to be accepted or just to be read again. */
export const TermsOfUseDialog = ({ open, onAccept, onClose }: Props) => {
    const { t } = useTranslation();
    const fluentStyles = useStyles();
    const {
        faq_url: faqUrl,
        contact_mail_url: contactMailUrl,
        information_security_policy_url: informationSecurityPolicyUrl,
        service_desk_url: serviceDeskUrl,
        terms_of_use_owner: owner,
        terms_of_use_contact_mail_url: ownerMailUrl
    } = useConfigContext();

    return (
        <Dialog modalType={onAccept ? "alert" : "modal"} open={open} onOpenChange={(_, data) => !data.open && onClose?.()}>
            <DialogSurface className={fluentStyles.surface} backdrop={{ className: backdropStyles.blurred }}>
                <DialogBody>
                    <DialogTitle
                        action={
                            onAccept ? undefined : <Button appearance="subtle" aria-label={t("common.close")} icon={<Dismiss24Regular />} onClick={onClose} />
                        }
                    >
                        {t("components.terms_of_use.label")}
                    </DialogTitle>
                    {/* Focusable so that opening the dialog starts at the top instead of scrolling to the first link. */}
                    <DialogContent className={styles.content} lang="de" tabIndex={0}>
                        <div className={styles.sections}>
                            <Section title="Zielgruppe">
                                MUCGPT darf von allen städtischen Mitarbeiter*innen und von allen Personen mit einem München-Account (muenchen.de Email-Adresse)
                                verwendet werden.
                            </Section>
                            <Section title="Erlaubte Nutzung">
                                MUCGPT darf nur im dienstlichen Kontext genutzt werden. Die Nutzung vergleichbarer kommerzieller KI-Produkte (z.B. ChatGPT,
                                Gemini etc.) ist nur mit öffentlichen Daten erlaubt.
                            </Section>
                            <Section title="Nicht erlaubte Nutzung">
                                MUCGPT darf nicht zu Hochrisiko-Zwecken im Sinne der Verordnung über künstliche Intelligenz (KI-Verordnung/ AI Act, VO [EU]
                                2024/1689) genutzt werden. Nähere Hinweise hierzu finden Sie in MUCGPT im Eingabebereich für Prompts bzw. Assistenten.
                            </Section>
                            <Section title="Informationssicherheit und Datenschutz">
                                Bei der Nutzung von MUCGPT dürfen keine personenbezogenen Daten (z.B. Name, Anschrift, E-Mail-Adressen etc.) oder als
                                vertraulich klassifizierte Daten (siehe{" "}
                                <ExternalLink href={informationSecurityPolicyUrl}>Regelwerk Informationssicherheit</ExternalLink>) eingegeben werden.
                            </Section>
                            <Section title="Überprüfung der Ergebnisse">
                                Die generierten Informationen bzw. Ergebnisse müssen stets auf inhaltliche Richtigkeit, Angemessenheit und Aktualität überprüft
                                und bei Bedarf angepasst werden. Es kann vorkommen, dass aufgrund einer älteren Datenbasis, MUCGPT veraltete Ergebnisse liefert.
                                Für die inhaltliche Richtigkeit ist immer der MUCGPT-Nutzende verantwortlich.
                            </Section>
                            <Section title="Weiterverwendung der Ergebnisse">
                                Die Verantwortung für die Weiterverwendung der Ergebnisse trägt die/der MUCGPT Nutzer*in. Die Ergebnisse müssen als solche
                                sowohl für intern, als auch für extern gekennzeichnet (z.B.: „Quelle: MUCGPT“) werden.{" "}
                                {faqUrl && (
                                    <>
                                        Siehe Details und weitere Zitierstile hierzu in den <ExternalLink href={faqUrl}>FAQs</ExternalLink>.{" "}
                                    </>
                                )}
                                Diese Verpflichtung gilt nicht, wenn der Inhalt einem Prozess der menschlichen Überprüfung oder redaktionellen Kontrolle
                                unterzogen wurde und eine natürliche oder juristische Person redaktionelle Verantwortung für die Veröffentlichung trägt.
                            </Section>
                            <Section title="Entscheidungsfindung">
                                MUCGPT darf nicht für abschließende Entscheidungen verwendet werden, die gegenüber Personen rechtliche Wirkung entfalten oder
                                sie in ähnlicher Weise erheblich beeinträchtigen (Art. 22 Abs. 1 DSGVO). Derartige Entscheidungen müssen stets von Menschen
                                getroffen werden.
                            </Section>
                            <Section title="Nachhaltigkeit/GreenIT">
                                Bitte denken Sie daran, dass bei der Nutzung von MUCGPT jede Anfrage Rechenleistung benötigt. Für Suchanfragen im Internet
                                empfehlen wir eine Suchmaschine wie Ecosia/Google oder andere Suchmaschinen zu verwenden.
                            </Section>
                            <Section title="Ansprechpartner*innen">
                                {contactMailUrl && (
                                    <>
                                        Bei Fragen und Feedback, sowie zum Melden von unangemessenen Ergebnissen von MUCGPT bitte an{" "}
                                        <MailLink href={contactMailUrl} /> wenden.{" "}
                                    </>
                                )}
                                Technische Fehler bitte an den <ExternalLink href={serviceDeskUrl}>zuständigen Servicedesk</ExternalLink> melden.
                            </Section>
                            {faqUrl && (
                                <Section title="FAQs">
                                    Weitere Fragen und Antworten (u.a. zu Ziel und Einsatzzwecke von MUCGPT sowie zur Weiterverwendung der Eingaben und
                                    Ergebnisse) geben die <ExternalLink href={faqUrl}>FAQs</ExternalLink>.
                                </Section>
                            )}
                            {owner && (
                                <Caption1 as="p" block>
                                    Verantwortlich für die Nutzungsbedingungen ist {owner}.
                                    {ownerMailUrl && (
                                        <>
                                            {" "}
                                            Bei Fragen oder Anmerkungen hierzu bitte an folgende E-Mail Adresse wenden: <MailLink href={ownerMailUrl} />
                                        </>
                                    )}
                                </Caption1>
                            )}
                        </div>
                    </DialogContent>
                    {onAccept && (
                        <DialogActions>
                            <Button appearance="primary" onClick={onAccept}>
                                {t("components.terms_of_use.accept")}
                            </Button>
                        </DialogActions>
                    )}
                </DialogBody>
            </DialogSurface>
        </Dialog>
    );
};

export default TermsOfUseDialog;
