import { Injectable } from '@angular/core';
import { ODataClient, 
  ODataActionResource, 
  ODataActionOptions, 
  ODataFunctionResource, 
  ODataFunctionOptions, 
  ODataEntitySetService, 
  ODataOptions,
  ODataBaseService,
  EntityKey } from 'angular-odata';<% for (let imp of imports) { %>
import { <%= imp.resolve().join(", ") %> } from '<%= imp.path() %>';<% } %>

// #region Custom
// #endregion Custom
@Injectable({ providedIn: 'root' })
export class <%= classify(name) %> extends ODataBaseService {
  constructor(client: ODataClient) {
    super(client, '<%= path %>', '<%= type %>');
  }<% for (let cal of callables) { %>
  // <%= cal.name() %>
  <%= cal.resourceFunction(imports) %>
  <%= cal.callableFunction(imports) %>
<% } %>
// #region Custom
// #endregion Custom
}
// #region Custom
// #endregion Custom
