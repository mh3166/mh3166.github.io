// Small, self-contained Office Open XML export for the classroom's static website.
const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkg = 'http://schemas.openxmlformats.org/package/2006/relationships';
const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const style = { body: 0, title: 1, header: 2, number: 3, money: 4, input: 5, decimal: 6, note: 7 };

function xml(value) {
  return String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function cell(ref, value, format = style.body) {
  const attributes = ' r="' + ref + '" s="' + format + '"';
  if (typeof value === 'number') return '<c' + attributes + '><v>' + value + '</v></c>';
  return '<c' + attributes + ' t="inlineStr"><is><t>' + xml(value) + '</t></is></c>';
}

function formula(ref, expression, cache, format = style.number) {
  return '<c r="' + ref + '" s="' + format + '"' + (typeof cache === 'string' ? ' t="str"' : '') +
    '><f>' + xml(expression) + '</f><v>' + xml(cache) + '</v></c>';
}

function row(index, cells, height = 17) {
  return '<row r="' + index + '" ht="' + height + '" customHeight="1">' + cells.join('') + '</row>';
}

function sheet(widths, rows, merges, drawing = false) {
  const columns = widths.map((width, i) => '<col min="' + (i+1) + '" max="' + (i+1) + '" width="' + width + '" customWidth="1"/>');
  return declaration + '<worksheet xmlns="' + ns + '" xmlns:r="' + rel + '"><sheetViews><sheetView showGridLines="0" workbookViewId="0"/></sheetViews>' +
    '<cols>' + columns.join('') + '</cols><sheetData>' + rows.join('') + '</sheetData>' +
    '<mergeCells count="' + merges.length + '">' + merges.map(ref => '<mergeCell ref="' + ref + '"/>').join('') +
    '</mergeCells>' + (drawing ? '<drawing r:id="rId1"/>' : '') + '</worksheet>';
}

function stylesXml() {
  const font = (color, size = 10, bold = false) => '<font>' + (bold ? '<b/>' : '') +
    '<sz val="' + size + '"/><color rgb="FF' + color + '"/><name val="Helvetica Neue"/></font>';
  const fill = color => '<fill><patternFill patternType="solid"><fgColor rgb="FF' + color + '"/><bgColor indexed="64"/></patternFill></fill>';
  const formats = [[0,0,0],[1,0,0],[2,2,0],[0,0,1],[0,0,164],[3,3,164],[0,0,165],[4,0,0]];
  const xfs = formats.map(([fontId,fillId,numFmtId], i) =>
    '<xf xfId="0" fontId="' + fontId + '" fillId="' + fillId + '" borderId="0" numFmtId="' + numFmtId +
    '" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"' +
    (i === style.note ? ' horizontal="left" indent="1" wrapText="1"' : '') + '/></xf>');
  return declaration + '<styleSheet xmlns="' + ns + '">' +
    '<numFmts count="2"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00##"/><numFmt numFmtId="165" formatCode="0.00####"/></numFmts>' +
    '<fonts count="5">' + [font('152F45'),font('152F45',14,true),font('FFFFFF',10,true),font('244C9A',10,true),font('445B68')].join('') + '</fonts>' +
    '<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
    fill('15575A') + fill('E5F2FA') + '</fills><borders count="1"><border/></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="' + xfs.length + '">' + xfs.join('') + '</cellXfs>' +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
}

function relationships(items) {
  return declaration + '<Relationships xmlns="' + pkg + '">' + items.map(([type,target], i) =>
    '<Relationship Id="rId' + (i+1) + '" Type="' + rel + '/' + type + '" Target="' + target + '"/>').join('') + '</Relationships>';
}

function workbookParts({bids, room, label, priceCents = null}) {
  if (!Array.isArray(bids) || !bids.length || bids.length > 1048571 ||
      !bids.every(p => Number.isSafeInteger(p) && p >= 0 && p <= 100000000)) {
    throw new Error('A nonempty sample of valid bid amounts is required.');
  }
  if (priceCents !== null && (!Number.isSafeInteger(priceCents) || priceCents < 0 || priceCents > 100000000)) {
    throw new Error('Invalid recommended price.');
  }
  const sorted = [...bids].sort((a,b) => a-b);
  const points = [];
  for (let i = 0; i < sorted.length; i++) {
    if (i === 0 || sorted[i] !== sorted[i-1]) points.push({cents: sorted[i], price: sorted[i]/100, buyers: sorted.length-i});
  }
  const prices = points.map(p => p.price);
  const quantities = points.map(p => p.buyers);
  const fit = points.length > 1;
  const mean = x => x.reduce((a,b) => a+b, 0) / x.length;
  const xbar = mean(prices), ybar = mean(quantities);
  const slope = fit ? points.reduce((s,p) => s+(p.price-xbar)*(p.buyers-ybar),0) /
    prices.reduce((s,x) => s+(x-xbar)**2,0) : null;
  const intercept = fit ? ybar-slope*xbar : null;
  const bidRange = 'Sample!$C$6:$C$' + (sorted.length+5);
  const xr = 'Demand!$B$6:$B$' + (points.length+5), yr = 'Demand!$C$6:$C$' + (points.length+5);
  const revenues = 'Demand!$D$6:$D$' + (points.length+5);
  const best = points.reduce((a,p) => p.cents*p.buyers > a.cents*a.buyers ? p : a);
  const optimal = fit ? Math.max(prices[0], (sorted.length-intercept)/slope,
    Math.min(prices.at(-1), -intercept/slope, -intercept/(2*slope))) : null;
  const sampleRows = [
    row(2,[cell('B2','Anonymous sample bids',style.title)],26),
    row(3,[cell('B3','Pricing Lab room ' + room + ' · ' + label + '. Each row is one response in US dollars, sorted by bid.',style.note)],44),
    row(5,[cell('B5','Response',style.header),cell('C5','Maximum willingness to pay ($)',style.header)],21),
    ...sorted.map((bid,i) => row(i+6,[cell('B'+(i+6),i+1,style.number),cell('C'+(i+6),bid/100,style.money)]))
  ];
  const demandRows = [
    row(2,[cell('B2','Demand at the tested prices',style.title)],26),
    row(3,[cell('B3','Each distinct bid in the export supplies one price. A buyer purchases when their bid equals or exceeds that price.',style.note)],42),
    row(5,[cell('B5','Test price ($)',style.header),cell('C5','Observed buyers',style.header),cell('D5','Observed revenue ($)',style.header)],21),
    ...points.map(({price,buyers},i) => {
      const n=i+6;
      return row(n,[cell('B'+n,price,style.money),
        formula('C'+n,'COUNTIF('+bidRange+',">="&B'+n+')',buyers),
        formula('D'+n,'ROUND(B'+n+'*C'+n+',2)',(Math.round(price*100)*buyers)/100,style.money)]);
    })
  ];
  const metric = (n, title, result, note) => row(n,[cell('B'+n,title),result,cell('D'+n,note,style.note)],31);
  const wholeBidCount = sorted.filter(c => c >= xbar*100 - 1e-8).length;
  const model = [
    row(2,[cell('B2','Fit demand and optimize revenue',style.title)],26),
    row(3,[cell('B3','Work in dollars per session and buyers in this sample. Demand contains the observations used for the fit.',style.note)],32),
    row(4,[cell('B4','Demand model',style.header),cell('C4','Value',style.header),cell('D4','Interpretation',style.header)],21),
    metric(5,'Sample size',formula('C5','COUNT('+bidRange+')',sorted.length),'Each sampled response represents one potential buyer.'),
    metric(6,'Intercept',formula('C6','IF(MAX('+xr+')>MIN('+xr+'),INTERCEPT('+yr+','+xr+'),"")',intercept ?? '',style.decimal),'Fitted buyers when the price equals zero.'),
    metric(7,'Slope',formula('C7','IF(MAX('+xr+')>MIN('+xr+'),SLOPE('+yr+','+xr+'),"")',slope ?? '',style.decimal),'Change in fitted buyers per $1 increase in price.'),
    metric(8,'Lowest tested price',formula('C8','MIN('+xr+')',prices[0],style.money),'Lower price bound for Solver.'),
    metric(9,'Highest tested price',formula('C9','MAX('+xr+')',prices.at(-1),style.money),'Upper price bound for Solver.'),
    row(11,[cell('B11','Pricing decision',style.header),cell('C11','Value',style.header),cell('D11','Interpretation',style.header)],21),
    metric(12,'Trial price ($)',cell('C12',xbar,style.input),'Edit this price or let Solver change it. The starting value is the mean tested price.'),
    metric(13,'Fitted buyers',formula('C13','IF(COUNT(C7)=1,C6+C7*C12,"")',fit ? ybar : '',style.decimal),'Linear demand = intercept + slope × price.'),
    metric(14,'Fitted revenue ($)',formula('C14','IF(COUNT(C13)=1,C12*C13,"")',fit ? xbar*ybar : '',style.money),'Maximize price × fitted buyers. This objective is quadratic in price.'),
    row(16,[cell('B16','Compare with the bids',style.header),cell('C16','Value',style.header),cell('D16','Interpretation',style.header)],21),
    metric(17,'Best observed price',formula('C17','INDEX('+xr+',MATCH(MAX('+revenues+'),'+revenues+',0))',best.price,style.money),'First tested price with the largest observed revenue.'),
    metric(18,'Best observed revenue',formula('C18','MAX('+revenues+')',best.price*best.buyers,style.money),'Largest price × actual buyer count on the Demand tab.'),
    metric(19,'Observed buyers at trial price',formula('C19','COUNTIF('+bidRange+',">="&C12)',wholeBidCount),'Counts actual buyers at the price in C12.'),
    metric(20,'Observed revenue at trial price',formula('C20','C12*C19',xbar*wholeBidCount,style.money),'Compare this amount with the fitted revenue in C14.')
  ];
  if (priceCents !== null) model.push(metric(21,'Student recommendation',cell('C21',priceCents/100,style.money),'Price submitted for this sample. Enter it in C12 to evaluate it.'));
  model.push(
    row(23,[cell('B23','Run Solver in Excel',style.header)],21),
    row(24,[cell('B24','1. Open Data > Solver. Set the objective to $C$14, choose Max, and change $C$12.',style.note)],33),
    row(25,[cell('B25','2. Constrain $C$12 >= $C$8 and $C$12 <= $C$9. Keep fitted buyers within the sample with $C$13 >= 0 and $C$13 <= $C$5.',style.note)],40),
    row(26,[cell('B26','3. Choose GRG Nonlinear and solve. Compare nearby whole-cent prices using C12 and the observed revenue in C20.',style.note)],38),
    row(27,[cell('B27',fit ? 'The model uses ordinary least squares on one observation per distinct tested price. The fitted and observed optima can differ.' :
      'This sample contains only one distinct bid. The slope and intercept are unidentified, so use the observed results or draw a more varied sample before running Solver.',style.note)],42),
    row(29,[cell('B29','Check the Solver solution',style.header),cell('C29','Value',style.header),cell('D29','Interpretation',style.header)],21),
    metric(30,'Model-optimal price',formula('C30','IF(COUNT(C7)=0,"",IF(C7<0,MAX(C8,(C5-C6)/C7,MIN(C9,-C6/C7,-C6/(2*C7))),C9))',
      optimal ?? '',style.money),'For a downward-sloping line, use the quadratic vertex −intercept/(2 × slope), bounded by the price and buyer constraints.'),
    metric(31,'Maximum fitted revenue',formula('C31','IF(COUNT(C30)=1,C30*(C6+C7*C30),"")',
      fit ? optimal*(intercept+slope*optimal) : '',style.money),'The optimized price and revenue should match C12 and C14 after Solver runs.')
  );
  const entry = (type, part) => '<Override PartName="/' + part + '" ContentType="application/vnd.openxmlformats-officedocument.' + type + '+xml"/>';
  const chartParts = fit ? [
    entry('drawing','xl/drawings/drawing1.xml'), entry('drawingml.chart','xl/charts/chart1.xml')
  ] : [];
  const titles = ['Sample','Demand','Model'];
  const parts = {
    '[Content_Types].xml': declaration + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      entry('spreadsheetml.sheet.main','xl/workbook.xml') + entry('spreadsheetml.styles','xl/styles.xml') +
      titles.map((_,i)=>entry('spreadsheetml.worksheet','xl/worksheets/sheet'+(i+1)+'.xml')).join('') + chartParts.join('') + '</Types>',
    '_rels/.rels': relationships([['officeDocument','xl/workbook.xml']]),
    'xl/workbook.xml': declaration + '<workbook xmlns="' + ns + '" xmlns:r="' + rel + '"><bookViews><workbookView activeTab="0"/></bookViews><sheets>' +
      titles.map((n,i) => '<sheet name="'+n+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('') +
      '</sheets><calcPr calcId="191029" calcMode="autoNoTable" fullCalcOnLoad="1" iterate="1" iterateCount="100" iterateDelta="0.001"/></workbook>',
    'xl/_rels/workbook.xml.rels': relationships([...titles.map((_,i)=>['worksheet','worksheets/sheet'+(i+1)+'.xml']),['styles','styles.xml']]),
    'xl/styles.xml': stylesXml(),
    'xl/worksheets/sheet1.xml': sheet([3,19,37],sampleRows,['B2:C2','B3:C3']),
    'xl/worksheets/sheet2.xml': sheet([3,18,21,24],demandRows,['B2:D2','B3:D3'],fit),
    'xl/worksheets/sheet3.xml': sheet([3,34,19,55],model,['B2:D2','B3:D3','B23:D23','B24:D24','B25:D25','B26:D26','B27:D27'])
  };
  if (fit) Object.assign(parts, chartFiles(xr, yr, prices, quantities));
  return parts;
}

function chartFiles(xRange, yRange, prices, quantities) {
  const chartNs = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
  const drawingNs = 'http://schemas.openxmlformats.org/drawingml/2006/main';
  const title = text => '<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>' +
    xml(text) + '</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>';
  const values = (range, data) => '<c:numRef><c:f>' + xml(range) + '</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="' +
    data.length + '"/>' + data.map((v,i)=>'<c:pt idx="'+i+'"><c:v>'+v+'</c:v></c:pt>').join('') + '</c:numCache></c:numRef>';
  const axis = (id, other, position, label) => '<c:valAx><c:axId val="'+id+'"/><c:scaling><c:orientation val="minMax"/></c:scaling>' +
    '<c:delete val="0"/><c:axPos val="'+position+'"/>' + (position==='l' ? '<c:majorGridlines/>' : '') + title(label) +
    '<c:tickLblPos val="nextTo"/><c:crossAx val="'+other+'"/><c:crosses val="autoZero"/><c:crossBetween val="midCat"/></c:valAx>';
  return {
    'xl/worksheets/_rels/sheet2.xml.rels': relationships([['drawing','../drawings/drawing1.xml']]),
    'xl/drawings/_rels/drawing1.xml.rels': relationships([['chart','../charts/chart1.xml']]),
    'xl/drawings/drawing1.xml': declaration +
      '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="'+drawingNs+'" xmlns:r="'+rel+'">' +
      '<xdr:oneCellAnchor><xdr:from><xdr:col>5</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>4</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>' +
      '<xdr:ext cx="5250000" cy="3150000"/><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="2" name="Sample demand"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr>' +
      '<xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="'+chartNs+'">' +
      '<c:chart xmlns:c="'+chartNs+'" r:id="rId1"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>',
    'xl/charts/chart1.xml': declaration + '<c:chartSpace xmlns:c="'+chartNs+'" xmlns:a="'+drawingNs+'"><c:chart>' +
      title('Observed sample demand and linear fit') + '<c:plotArea><c:layout/><c:scatterChart><c:scatterStyle val="marker"/><c:ser><c:idx val="0"/>' +
      '<c:order val="0"/><c:tx><c:v>Observed buyers</c:v></c:tx><c:spPr><a:ln><a:noFill/></a:ln></c:spPr>' +
      '<c:marker><c:symbol val="circle"/><c:size val="6"/></c:marker><c:trendline><c:spPr><a:ln w="20000"><a:solidFill><a:srgbClr val="147477"/></a:solidFill></a:ln></c:spPr>' +
      '<c:trendlineType val="linear"/><c:dispRSqr val="0"/><c:dispEq val="0"/></c:trendline><c:xVal>' + values(xRange,prices) + '</c:xVal><c:yVal>' + values(yRange,quantities) +
      '</c:yVal></c:ser><c:axId val="100"/><c:axId val="200"/></c:scatterChart>' +
      axis(100,200,'b','Price per session ($)') + axis(200,100,'l','Buyers in the sample') + '</c:plotArea><c:plotVisOnly val="1"/></c:chart></c:chartSpace>'
  };
}

const crcTable = Array.from({length:256}, (_,i) => {
  let word = i;
  for (let bit=0; bit<8; bit++) word = (word >>> 1) ^ ((word & 1) ? 0xedb88320 : 0);
  return word >>> 0;
});

function crc32(data) {
  let crc = 0xffffffff;
  for (const byte of data) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
  return (crc ^ 0xffffffff) >>> 0;
}

// XLSX is a ZIP archive. Stored entries keep small classroom exports entirely offline.
function zipStore(parts) {
  const encoder = new TextEncoder();
  const local = [], central = [];
  let offset = 0, centralBytes = 0;
  for (const [name,xmlText] of Object.entries(parts)) {
    const fileName=encoder.encode(name), data=encoder.encode(xmlText), crc=crc32(data);
    const header=new Uint8Array(30+fileName.length), h=new DataView(header.buffer);
    h.setUint32(0,0x04034b50,true); h.setUint16(4,20,true); h.setUint16(12,33,true);
    h.setUint32(14,crc,true); h.setUint32(18,data.length,true); h.setUint32(22,data.length,true);
    h.setUint16(26,fileName.length,true); header.set(fileName,30);
    const record=new Uint8Array(46+fileName.length), c=new DataView(record.buffer);
    c.setUint32(0,0x02014b50,true); c.setUint16(4,20,true); c.setUint16(6,20,true); c.setUint16(14,33,true);
    c.setUint32(16,crc,true); c.setUint32(20,data.length,true); c.setUint32(24,data.length,true);
    c.setUint16(28,fileName.length,true); c.setUint32(42,offset,true); record.set(fileName,46);
    local.push(header,data); central.push(record);
    offset+=header.length+data.length; centralBytes+=record.length;
  }
  const end=new Uint8Array(22), e=new DataView(end.buffer);
  e.setUint32(0,0x06054b50,true); e.setUint16(8,central.length,true); e.setUint16(10,central.length,true);
  e.setUint32(12,centralBytes,true); e.setUint32(16,offset,true);
  return new Blob([...local,...central,end],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}

export function pricingSampleWorkbook(sample) {
  return zipStore(workbookParts(sample));
}

export function exportPricingSample(sample) {
  const href = URL.createObjectURL(pricingSampleWorkbook(sample));
  const a = document.createElement('a');
  a.href = href;
  a.download = ('Pricing Lab - ' + sample.room + ' - ' + sample.label).replace(/[^A-Za-z0-9._ -]/g,'').slice(0,120) + '.xlsx';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 30000);
}
