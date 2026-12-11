# Partner groups: admin guide

Sign in as a platform admin and open **Partner groups** in the sidebar, or `/partner-groups`.

A group is a reusable list of agencies. For example, put several Polish agencies in one group, then allow that group to book selected tours on Sundays. A company can belong to several groups. Groups control tour visibility and permitted booking dates; prices, discounts, guide schedules and capacity are managed separately. A guide does not need to be scheduled before a partner can book.

## Finding your way around

Search the directory by group name or description, filter Active/Archived/All, then select a group. On a phone, the directory sits above the selected group.

| View | What it does |
| --- | --- |
| Members | Search agencies, filter account status, add partners, open a partner profile, or remove selected members. |
| Linked tours | Show tours containing this group's allow/exclude rules and date windows; open the tour editor or check a member's effective access. |
| Activity | Show group creation, edits, membership changes, archive/restore, copies and exports, with actor, time and recorded change reason. |

**Edit group** changes its name/description. The **… Group actions** menu contains **Check tour access**, **Connect a tour**, **Copy group**, **Export filtered members**, and **Archive/Restore group**. These less frequent actions stay in the menu to keep the page clear.

Activity covers changes to the group. Tour access edits are recorded against the tour in the platform audit system.

## Create a group and add agencies

1. Click **New group**.
2. Enter a clear **Group name**, such as “Polish agencies”. Description is optional.
3. Enter a **Change reason** of at least 10 characters, then click **Save group**.
4. In **Members**, click **Add partners**.
5. Search agencies and check the ones you want. Existing members are hidden. **Select visible partners** selects the current results page. Selections remain while searching/changing pages inside this popup; the saved-change limit is 1,000 partners.
6. Enter a reason and click **Add selected**. The member count updates.

Use **Member status** to find active, suspended or other account states. Filtering does not change membership or the group's total member count. Inactive accounts still require activation before booking.

To remove members, check names on the current member page and click **Remove selected**, or use a row's remove icon. Review the names, enter a reason and confirm. Changing the search/status/member page clears this removal selection, preventing accidental removal of hidden members.

## Connect a group to a product/tour

**Yes, active groups appear when you create or edit a product.** Find them under **Operations → Partner access**, after the initial tour draft exists.

Starting from Partner groups:

1. Select the group. Open **Linked tours → Connect a tour**, or choose **Connect a tour** in the **…** menu.
2. Search/select an existing tour, then click **Open tour access**. Its editor opens at **Operations → Partner access**, with your group selected in the rule builder.
3. Set **Tour visibility** to **Only selected groups or partners** if access should be limited.
4. Set **Rule** to **Allow access** and **Applies to** to **Partner groups**.
5. Confirm the group checkbox. Optional **From tour date** / **Until tour date** bounds are inclusive.
6. Click **Add access rule**. Review the rule listed below the builder.
7. Enter **Reason for access change**, then click **Save tour access**.
8. Publish the tour once its other requirements are complete. Draft tours cannot be booked.

For a new tour, the connect popup offers **Create tour**. Fill the basics and click **Create draft** first. Open **Operations → Partner access**; the group is preselected. Add/save the rule as above. Opening the editor or selecting a checkbox does not automatically save a permission.

You can also start at **Products → New tour**, create the draft, and select any active group under Partner access. **Manage partner groups** opens the directory in another tab so the tour editor stays open.

### How the rules work

- **Available to all partners:** all eligible partner accounts have access unless a matching exclusion blocks them. Adding an allow rule does not make a public tour exclusive to that group.
- **Only selected groups or partners:** the partner needs a matching allow rule for the service date.
- **Exclude:** a matching exclusion wins over all matching permissions, including permissions from another group.
- Adding/removing a member changes access through this group's existing rules. Existing booking records are preserved; membership changes do not automatically cancel them.

### Custom booking dates

In the tour editor, open **Policies & access → Partner access**. Choose **Only selected groups and partners** when the tour should be exclusive to the selected audience. **All partners** gives baseline access to everyone, even if an allow rule names just one group.

Use **Add rule** to select groups and individual partners together. Choose **Every day**, **Selected weekdays**, or **Specific dates**. Under **Date limits and exceptions**, optionally set inclusive date bounds, extra dates, or blocked dates. Leave the end date empty for an unlimited recurrence. Blocked dates create separate block cards for the same audience.

Allowed days combine across all matching groups and individual rules. Any matching block wins. For example, Poland group can have Sundays, another group Mondays and Tuesdays, and a partner in both groups can book all three weekdays unless a block applies. A rule cannot open dates closed by the tour schedule, booking cutoff, stop-sell, or capacity.

Each card supports **Edit**, **Duplicate**, and **Remove**. **Done editing** adds changes to the unsaved configuration; **Save changes** in the tour editor saves it. **Preview as partner** shows the current unsaved rules together with live tour availability. Select a date in the preview to inspect its explanation.

Partner and staff booking calendars display unavailable dates disabled. Typed dates and direct booking requests receive the same server checks. Existing submitted bookings keep their dates and seats after rule changes; new bookings, draft submissions, and changes to the tour or service date use current permissions.

## Check a partner's access

1. Choose **… → Check tour access**, or **Check access** on a linked tour card.
2. Select a tour, search/select a current member, and choose the **Service date**.
3. Click **Check access**.
4. Read **Access allowed** / **Access blocked** and the explanation. Expand **Matching rules** to see applicable group, individual and all-partner rules.

The check includes the member's other active groups. It explains unpublished tours, inactive categories, exclusions and missing permissions. It checks access only; pricing, availability, passenger requirements and other booking validations run during reservation. Account activation is called out separately.

## Copy, export, archive and restore

**Copy group:** choose a distinct name, optionally keep **Copy current members** checked, and provide a reason. The new group is active. It copies current membership at save time, not the filtered page. Tour rules stay with the original group; connect the new group explicitly. Retrying the same request does not create another copy.

**Export filtered members:** set **Search members** / **Member status**, then choose this menu action. The CSV contains every matching member across all pages: group, legal name, display name, status and partner ID. It handles commas/quotes and protects spreadsheet formula prefixes. It excludes financial and passenger data. Exports appear in Activity; use **Refresh activity** if needed.

**Archive group:** review the effect, enter a reason and confirm. Members/rules remain stored. Both allow and exclude rules belonging to the group are ignored while archived, so review both effects first. Membership editing and connecting tours are disabled. Export, copy and access checks remain available.

**Restore group:** find it under Archived groups, then choose **… → Restore group** and provide a reason. Stored rules become effective again and membership editing is enabled.

## Quick end-to-end test

1. Create a test group and add two test agencies. Verify their names and the count.
2. Connect a published test tour, use restricted visibility, add an allow rule for this group, and save.
3. Check a member on an allowed service date. Expect **Access allowed**.
4. Add a temporary individual exclusion in the tour editor. Check that date again: expect **Access blocked** with the exclusion explained. A date outside the exclusion should remain allowed when covered by the allow rule.
5. Sign in with an active member agency: the tour should appear under **Tours/Products** and be bookable when other booking requirements are satisfied. An agency outside all allowed groups should not receive access to this restricted tour.
6. Copy the group. Verify copied members and an empty **Linked tours** view.
7. Filter members and export. Verify the CSV matches the filter and includes records beyond the displayed page.
8. Check Activity and test Next/Previous on lists with multiple pages.
9. Archive/restore the group. Verify member retention and both access transitions.
10. Test phone width, both themes and keyboard navigation. Menus, tabs, popups and lists should fit without horizontal page scrolling.

All management endpoints require a platform admin. Partner accounts cannot access the directory/export or perform its actions. Lists/lookups use bounded server-side cursor pages; CSV exports stream in bounded batches.

Use [the testing guide](testing.md) for current commands; generated results are not source documentation.
