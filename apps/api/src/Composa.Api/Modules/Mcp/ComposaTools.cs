using System.ComponentModel;
using System.Text.Json;
using ModelContextProtocol;
using ModelContextProtocol.Server;

namespace Composa.Api.Modules.Mcp;

/// <summary>One tool per app action. Each is a thin call to the matching /api endpoint (see <see cref="SelfApi"/>).</summary>
[McpServerToolType]
public sealed class ComposaTools(SelfApi api)
{
    private static string Ds(Guid id) => $"design-systems/{id}";

    private static byte[] FromBase64(string data, string what)
    {
        try { return Convert.FromBase64String(data); }
        catch (FormatException) { throw new McpException($"{what} is not valid base64."); }
    }

    // ── Account and design systems ──

    [McpServerTool(Name = "whoami", ReadOnly = true), Description("The signed-in user (owner of the API key).")]
    public Task<string> WhoAmI() => api.GetAsync("auth/me");

    [McpServerTool(Name = "list_design_systems", ReadOnly = true), Description("Design systems you own or that are shared with you. Each has id, name, your role and the latest release.")]
    public Task<string> ListDesignSystems([Description("mine (you own or edit), shared (added to as a viewer), public (open to all signed-in users) or archived (read-only until the owner restores them)")] string scope = "mine") =>
        api.GetAsync($"design-systems?scope={Uri.EscapeDataString(scope)}");

    [McpServerTool(Name = "get_design_system", ReadOnly = true), Description("One design system's summary, including its version for update_design_system.")]
    public Task<string> GetDesignSystem(Guid designSystemId) => api.GetAsync(Ds(designSystemId));

    [McpServerTool(Name = "create_design_system"), Description("Create an empty design system you own.")]
    public Task<string> CreateDesignSystem(string name, string? description = null) =>
        api.SendAsync(HttpMethod.Post, "design-systems", new { name, description });

    [McpServerTool(Name = "update_design_system", Idempotent = true), Description("Rename a design system or change its description.")]
    public Task<string> UpdateDesignSystem(Guid designSystemId, string name, string? description, [Description("version from get_design_system")] int version) =>
        api.SendAsync(HttpMethod.Patch, Ds(designSystemId), new { name, description, version });

    [McpServerTool(Name = "set_visibility", Idempotent = true), Description("Owner only. private = only members; allUsers = every signed-in user can view published releases.")]
    public Task<string> SetVisibility(Guid designSystemId, [Description("private or allUsers")] string visibility) =>
        api.SendAsync(HttpMethod.Put, $"{Ds(designSystemId)}/visibility", new { visibility });

    [McpServerTool(Name = "delete_design_system", Destructive = true), Description("Owner only. Permanently deletes the design system, its draft and all releases.")]
    public Task<string> DeleteDesignSystem(Guid designSystemId) => api.SendAsync(HttpMethod.Delete, Ds(designSystemId));

    [McpServerTool(Name = "get_activity", ReadOnly = true), Description("Recent changes to a design system: who did what, newest first.")]
    public Task<string> GetActivity(Guid designSystemId) => api.GetAsync($"{Ds(designSystemId)}/activity");

    // ── Sharing ──

    [McpServerTool(Name = "list_members", ReadOnly = true), Description("People with access to a design system and their roles.")]
    public Task<string> ListMembers(Guid designSystemId) => api.GetAsync($"{Ds(designSystemId)}/members");

    [McpServerTool(Name = "search_users", ReadOnly = true), Description("Find people by name or email (at least 2 characters), to add as members.")]
    public Task<string> SearchUsers(string query) => api.GetAsync($"users?query={Uri.EscapeDataString(query)}");

    [McpServerTool(Name = "set_member", Idempotent = true), Description("Owner only. Add a person or change their role.")]
    public Task<string> SetMember(Guid designSystemId, Guid userId, [Description("editor or viewer")] string role) =>
        api.SendAsync(HttpMethod.Put, $"{Ds(designSystemId)}/members/{userId}", new { role });

    [McpServerTool(Name = "remove_member", Destructive = true), Description("Owner only. Remove a person's access.")]
    public Task<string> RemoveMember(Guid designSystemId, Guid userId) => api.SendAsync(HttpMethod.Delete, $"{Ds(designSystemId)}/members/{userId}");

    [McpServerTool(Name = "transfer_ownership", Destructive = true), Description("Owner only. Make another person (find them with search_users) the owner. You stay on as an editor and can no longer manage sharing.")]
    public Task<string> TransferOwnership(Guid designSystemId, Guid userId) => api.SendAsync(HttpMethod.Put, $"{Ds(designSystemId)}/owner", new { userId });

    // ── Draft: everything ──

    [McpServerTool(Name = "get_draft_snapshot", ReadOnly = true), Description("The whole draft in one call: tokens, components, shared styles, docs and asset list.")]
    public Task<string> GetDraftSnapshot(Guid designSystemId) => api.GetAsync($"{Ds(designSystemId)}/draft/snapshot");

    // ── Tokens ──

    [McpServerTool(Name = "get_tokens", ReadOnly = true), Description("The draft token document (color, type, spacing, radius, shadow) and its version.")]
    public Task<string> GetTokens(Guid designSystemId) => api.GetAsync($"{Ds(designSystemId)}/draft/tokens");

    [McpServerTool(Name = "save_tokens", Idempotent = true), Description("Replace the draft token document. Send the full document in the shape get_tokens returns.")]
    public Task<string> SaveTokens(Guid designSystemId, [Description("the full token document")] JsonElement document, [Description("version from get_tokens")] int version) =>
        api.SendAsync(HttpMethod.Put, $"{Ds(designSystemId)}/draft/tokens", new { document, version });

    // ── Components ──

    [McpServerTool(Name = "list_components", ReadOnly = true), Description("Draft components with their preview HTML, readme and versions.")]
    public Task<string> ListComponents(Guid designSystemId) => api.GetAsync($"{Ds(designSystemId)}/draft/components");

    [McpServerTool(Name = "create_component"), Description("Add a component. previewHtml is rendered in a sandboxed frame with the shared styles and token CSS variables (var(--color-primary) etc.).")]
    public Task<string> CreateComponent(Guid designSystemId, [Description("letters, numbers, spaces, _ or -")] string name, [Description("catalog group, e.g. Actions")] string group,
        string previewHtml, [Description("preview height in px")] int height = 160, string readme = "", string? subtitle = null) =>
        api.SendAsync(HttpMethod.Post, $"{Ds(designSystemId)}/draft/components", new { name, group, subtitle, height, readme, previewHtml });

    [McpServerTool(Name = "update_component", Idempotent = true), Description("Replace a component's fields. Send every field.")]
    public Task<string> UpdateComponent(Guid designSystemId, Guid componentId, string name, string group, string previewHtml, int height, string readme, string? subtitle,
        [Description("version from list_components")] int version) =>
        api.SendAsync(HttpMethod.Put, $"{Ds(designSystemId)}/draft/components/{componentId}", new { name, group, subtitle, height, readme, previewHtml, version });

    [McpServerTool(Name = "delete_component", Destructive = true), Description("Delete a draft component.")]
    public Task<string> DeleteComponent(Guid designSystemId, Guid componentId) => api.SendAsync(HttpMethod.Delete, $"{Ds(designSystemId)}/draft/components/{componentId}");

    [McpServerTool(Name = "get_styles", ReadOnly = true), Description("The shared component stylesheet (CSS) and its version.")]
    public Task<string> GetStyles(Guid designSystemId) => api.GetAsync($"{Ds(designSystemId)}/draft/styles");

    [McpServerTool(Name = "save_styles", Idempotent = true), Description("Replace the shared component stylesheet.")]
    public Task<string> SaveStyles(Guid designSystemId, string css, [Description("version from get_styles")] int version) =>
        api.SendAsync(HttpMethod.Put, $"{Ds(designSystemId)}/draft/styles", new { css, version });

    // ── Docs ──

    [McpServerTool(Name = "list_docs", ReadOnly = true), Description("Draft docs pages (markdown) with versions.")]
    public Task<string> ListDocs(Guid designSystemId) => api.GetAsync($"{Ds(designSystemId)}/draft/docs");

    [McpServerTool(Name = "create_doc"), Description("Add a markdown docs page.")]
    public Task<string> CreateDoc(Guid designSystemId, [Description("lowercase letters, numbers and dashes")] string slug, string title, string markdown, int order = 1) =>
        api.SendAsync(HttpMethod.Post, $"{Ds(designSystemId)}/draft/docs", new { slug, title, markdown, order });

    [McpServerTool(Name = "update_doc", Idempotent = true), Description("Replace a docs page. Send every field.")]
    public Task<string> UpdateDoc(Guid designSystemId, Guid pageId, string slug, string title, string markdown, int order, [Description("version from list_docs")] int version) =>
        api.SendAsync(HttpMethod.Put, $"{Ds(designSystemId)}/draft/docs/{pageId}", new { slug, title, markdown, order, version });

    [McpServerTool(Name = "delete_doc", Destructive = true), Description("Delete a docs page.")]
    public Task<string> DeleteDoc(Guid designSystemId, Guid pageId) => api.SendAsync(HttpMethod.Delete, $"{Ds(designSystemId)}/draft/docs/{pageId}");

    // ── Assets ──

    [McpServerTool(Name = "list_assets", ReadOnly = true), Description("Draft assets (images, fonts) by group.")]
    public Task<string> ListAssets(Guid designSystemId) => api.GetAsync($"{Ds(designSystemId)}/draft/assets");

    [McpServerTool(Name = "get_asset_content", ReadOnly = true), Description("An asset's bytes as base64.")]
    public Task<string> GetAssetContent(Guid designSystemId, Guid assetId) => api.GetBase64Async($"{Ds(designSystemId)}/draft/assets/{assetId}/content");

    [McpServerTool(Name = "upload_asset"), Description("Upload an asset (svg, png, jpg, webp, gif or woff2; max 2 MB).")]
    public Task<string> UploadAsset(Guid designSystemId, [Description("group, e.g. Logos")] string group, [Description("file name with extension")] string fileName,
        [Description("file content as base64")] string contentBase64)
    {
        var form = new MultipartFormDataContent
        {
            { new ByteArrayContent(FromBase64(contentBase64, "contentBase64")), "file", fileName },
            { new StringContent(group), "group" },
        };
        return api.SendAsync(HttpMethod.Post, $"{Ds(designSystemId)}/draft/assets", content: form);
    }

    [McpServerTool(Name = "delete_asset", Destructive = true), Description("Delete a draft asset.")]
    public Task<string> DeleteAsset(Guid designSystemId, Guid assetId) => api.SendAsync(HttpMethod.Delete, $"{Ds(designSystemId)}/draft/assets/{assetId}");

    // ── Releases, import and export ──

    [McpServerTool(Name = "list_releases", ReadOnly = true), Description("Published releases, newest first.")]
    public Task<string> ListReleases(Guid designSystemId) => api.GetAsync($"{Ds(designSystemId)}/releases");

    [McpServerTool(Name = "get_release", ReadOnly = true), Description("A published release with its full snapshot.")]
    public Task<string> GetRelease(Guid designSystemId, int number) => api.GetAsync($"{Ds(designSystemId)}/releases/{number}");

    [McpServerTool(Name = "publish_release"), Description("Publish the current draft as the next numbered release. Readers see releases, not the draft.")]
    public Task<string> PublishRelease(Guid designSystemId, [Description("release notes")] string notes) =>
        api.SendAsync(HttpMethod.Post, $"{Ds(designSystemId)}/releases", new { notes });

    [McpServerTool(Name = "restore_release", Destructive = true), Description("Replace the whole draft with a published release's content.")]
    public Task<string> RestoreRelease(Guid designSystemId, int number) => api.SendAsync(HttpMethod.Post, $"{Ds(designSystemId)}/releases/{number}/restore");

    [McpServerTool(Name = "export_zip", ReadOnly = true), Description("Export the draft (or a release) as a zip, returned as base64.")]
    public Task<string> ExportZip(Guid designSystemId, [Description("release number; omit for the draft")] int? release = null) =>
        api.GetBase64Async(release is { } n ? $"{Ds(designSystemId)}/releases/{n}/export.zip" : $"{Ds(designSystemId)}/draft/export.zip");

    [McpServerTool(Name = "import_design_system"), Description("Create a design system from a zip (tokens.json, design-system.json, components/<Name>/preview.html + README.md, components/bundle.css, *.md docs, assets/<group>/<file>). Max 20 MB.")]
    public Task<string> ImportDesignSystem([Description("zip file as base64")] string zipBase64)
    {
        var form = new MultipartFormDataContent { { new ByteArrayContent(FromBase64(zipBase64, "zipBase64")), "file", "import.zip" } };
        return api.SendAsync(HttpMethod.Post, "design-systems/import", content: form);
    }

    [McpServerTool(Name = "import_zip_into_draft", Destructive = true), Description("Replace an existing design system's whole draft with a zip (same format as import_design_system). Name, description, members and releases stay. Max 20 MB.")]
    public Task<string> ImportZipIntoDraft(Guid designSystemId, [Description("zip file as base64")] string zipBase64)
    {
        var form = new MultipartFormDataContent { { new ByteArrayContent(FromBase64(zipBase64, "zipBase64")), "file", "import.zip" } };
        return api.SendAsync(HttpMethod.Post, $"{Ds(designSystemId)}/draft/import", content: form);
    }

    [McpServerTool(Name = "copy_design_system"), Description("Create a new design system you own from another one's draft (needs editor access) or one of its releases.")]
    public Task<string> CopyDesignSystem(Guid designSystemId, [Description("name for the copy; default \"Copy of <name>\"")] string? name = null,
        [Description("release number to copy; omit for the draft")] int? release = null) =>
        api.SendAsync(HttpMethod.Post, $"{Ds(designSystemId)}/copy", new { name, release });
}
