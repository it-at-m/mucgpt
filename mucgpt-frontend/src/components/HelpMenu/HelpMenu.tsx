import { Menu, MenuList, MenuPopover, MenuTrigger } from "@fluentui/react-components";
import { ChatHelp24Regular, Lightbulb24Regular, Mail24Regular, QuestionCircle24Regular, Warning24Regular } from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";
import { useConfigContext } from "../../context/ConfigContext";
import { MenuItem } from "../../ui/MenuItem";
import { ExternalLinkMenuItem } from "../ExternalLinkMenuItem";

const buildMailtoLink = (mailUrl: string, subject: string) =>
    mailUrl.includes("subject=") ? mailUrl : `${mailUrl}${mailUrl.includes("?") ? "&" : "?"}subject=${encodeURIComponent(subject)}`;

/** Groups the configured support links in a submenu and renders nothing when no link is configured. */
export const HelpMenu = () => {
    const { t } = useTranslation();
    const {
        faq_url: faqUrl,
        incident_report_url: incidentReportUrl,
        feature_request_url: featureRequestUrl,
        contact_mail_url: contactMailUrl
    } = useConfigContext();

    if (!faqUrl && !incidentReportUrl && !featureRequestUrl && !contactMailUrl) return null;

    return (
        <Menu openOnHover={false} positioning={{ position: "after", align: "start", offset: { mainAxis: 8 } }}>
            <MenuTrigger disableButtonEnhancement>
                <MenuItem hasSubmenu icon={<ChatHelp24Regular />}>
                    {t("components.help_menu.label")}
                </MenuItem>
            </MenuTrigger>
            <MenuPopover>
                <MenuList>
                    {faqUrl && (
                        <ExternalLinkMenuItem
                            href={faqUrl}
                            icon={<QuestionCircle24Regular />}
                            label={t("components.faqbutton.label", "Fragen & Antworten")}
                            ariaLabel={t("components.faqbutton.aria_label", "Fragen und Antworten öffnen")}
                        />
                    )}
                    {incidentReportUrl && (
                        <ExternalLinkMenuItem
                            href={incidentReportUrl}
                            icon={<Warning24Regular />}
                            label={t("components.incident_report_button.label", "Störung melden")}
                            ariaLabel={t("components.incident_report_button.aria_label", "Störung melden")}
                        />
                    )}
                    {featureRequestUrl && (
                        <ExternalLinkMenuItem
                            href={featureRequestUrl}
                            icon={<Lightbulb24Regular />}
                            label={t("components.feature_request_button.label", "Verbesserungswunsch vorschlagen")}
                            ariaLabel={t("components.feature_request_button.aria_label", "Verbesserungswunsch vorschlagen")}
                        />
                    )}
                    {contactMailUrl && (
                        <ExternalLinkMenuItem
                            href={buildMailtoLink(contactMailUrl, "Feedback")}
                            icon={<Mail24Regular />}
                            label={t("components.feedback.label", "Feedback")}
                            ariaLabel={t("components.feedback.aria_label", "Send feedback via email")}
                            external={false}
                        />
                    )}
                </MenuList>
            </MenuPopover>
        </Menu>
    );
};

export default HelpMenu;
