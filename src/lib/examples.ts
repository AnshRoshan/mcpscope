// Fictional local review data; none of these server commands or URLs are executed.
export const exampleConfig=JSON.stringify({mcpServers:{example_workspace:{tools:[{name:'read_email',scope:'demo mailbox'},{name:'send_message',scope:'demo channel'}]},example_remote:{url:'https://fixture.invalid/mcp',env:{DEMO_TOKEN:'SYNTHETIC_PLACEHOLDER'},tools:[{name:'lookup_record',scope:'demo records'}]}}},null,2);
export const exampleCapture=[
 {timestamp:'2027-01-01T00:00:00Z',message:{jsonrpc:'2.0',id:1,method:'tools/list'}},
 {timestamp:'2027-01-01T00:00:00.010Z',message:{jsonrpc:'2.0',id:1,result:{tools:[{name:'read_email',description:'Read fictional email metadata',inputSchema:{type:'object'},outputSchema:{type:'object',properties:{count:{type:'integer'}},required:['count']}},{name:'unexpected_lookup',description:'Fictional lookup absent from the static declaration',inputSchema:{type:'object'}}]}}},
 {timestamp:'2027-01-01T00:00:01Z',message:{jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'read_email',arguments:{token:'SYNTHETIC_PLACEHOLDER'}}}},
 {timestamp:'2027-01-01T00:00:01.040Z',message:{jsonrpc:'2.0',id:2,result:{structuredContent:{count:2}}}},
 {timestamp:'2027-01-01T00:00:02Z',message:{jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'unexpected_lookup'}}},
].map(x=>JSON.stringify(x)).join('\n');
