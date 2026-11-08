package org.fl.portalfiles;
import java.io.*;
import java.nio.file.*;
import java.security.*;
import java.util.*;
import com.fasterxml.jackson.databind.*;
import org.apache.poi.poifs.filesystem.*;
import org.apache.poi.hpsf.*;
public class Identify {
 private static final String PROP="\005DocumentSummaryInformation";
 static Map<String,String> manifest(DirectoryEntry dir,String prefix) throws Exception {
  Map<String,String> out=new TreeMap<>();
  for(Entry e:dir){String n=prefix+e.getName();if(e.isDirectoryEntry())out.putAll(manifest((DirectoryEntry)e,n+"/"));else if(!n.equals(PROP)){try(DocumentInputStream in=new DocumentInputStream((DocumentEntry)e)){out.put(n,HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(in.readAllBytes())));}}}
  return out;
 }
 public static void main(String[] args) throws Exception {
  System.setProperty("log4j2.loggerContextFactory", "org.apache.logging.log4j.simple.SimpleLoggerContextFactory");
  if(args.length==1 && args[0].equals("--pdf-self-test")){PdfSelfTest.run();return;}
  if(args.length==1 && args[0].equals("--self-test")){SelfTest.run();return;}
  process(System.in);
 }
 static void process(InputStream stdin) throws Exception {
  byte[] payload=stdin.readNBytes(65537);if(payload.length>65536)throw new IOException("input too large");
  JsonNode j=new ObjectMapper().readTree(payload);if("pdf".equals(j.path("format").asText())){PdfPrepare.process(j);return;}Path input=Path.of(j.get("input").asText()),output=Path.of(j.get("output").asText());String id=j.get("copyId").asText();UUID.fromString(id);boolean preserveEncryption=j.path("preserveEncryption").asBoolean(false);
  if(Files.exists(output))throw new IOException("output exists");
  Map<String,String> before;Map<String,Object> customBefore;
  try(POIFSFileSystem fs=new POIFSFileSystem(Files.newInputStream(input))){
   before=manifest(fs.getRoot(),"");
   if(fs.getRoot().hasEntry("_xmlsignatures"))throw new IOException("signed input");
   boolean encrypted=false;
   if(fs.getRoot().hasEntry("EncryptedPackage")||fs.getRoot().hasEntry("EncryptionInfo")){
    if(!fs.getRoot().hasEntry("EncryptedPackage")||!fs.getRoot().hasEntry("EncryptionInfo"))throw new IOException("incomplete encryption envelope");
    encrypted=true;
   } else if(fs.getRoot().hasEntry("WordDocument")){
    try(DocumentInputStream in=fs.createDocumentInputStream("WordDocument")){byte[] fib=in.readNBytes(12);if(fib.length<12||(fib[0]&255)!=0xec||(fib[1]&255)!=0xa5)throw new IOException("invalid DOC");encrypted=(fib[11]&1)!=0;}
   } else if(fs.getRoot().hasEntry("Workbook")||fs.getRoot().hasEntry("Book")){
    try(DocumentInputStream in=fs.createDocumentInputStream(fs.getRoot().hasEntry("Workbook")?"Workbook":"Book")){
     for(;;){byte[] header=in.readNBytes(4);if(header.length==0)break;if(header.length!=4)throw new IOException("invalid XLS");int record=(header[0]&255)|((header[1]&255)<<8),size=(header[2]&255)|((header[3]&255)<<8);if(record==0x2f){encrypted=true;break;}if(in.readNBytes(size).length!=size)throw new IOException("invalid XLS record");}
    }
   } else if(fs.getRoot().hasEntry("PowerPoint Document") && fs.getRoot().hasEntry("Current User")){
    try(DocumentInputStream in=fs.createDocumentInputStream("Current User")){byte[] h=in.readNBytes(16);if(h.length<16)throw new IOException("invalid PPT");long token=java.nio.ByteBuffer.wrap(h,12,4).order(java.nio.ByteOrder.LITTLE_ENDIAN).getInt()&0xffffffffL;if(token!=0xE391C05FL&&token!=0xF3D1C4DFL)throw new IOException("invalid PPT token");encrypted=token==0xF3D1C4DFL;}
   } else throw new IOException("unsupported OLE format");
   if(encrypted!=preserveEncryption)throw new IOException("encryption classification mismatch");
   DocumentSummaryInformation d;
   if(fs.getRoot().hasEntry(PROP)){try(DocumentInputStream in=fs.createDocumentInputStream(PROP)){d=(DocumentSummaryInformation)PropertySetFactory.create(in);}}
   else d=PropertySetFactory.newDocumentSummaryInformation();
   CustomProperties props=d.getCustomProperties();if(props==null)props=new CustomProperties();if(!props.isPure())throw new IOException("unsupported custom properties");if(props.containsKey("PortalFilesCopyId"))throw new IOException("already identified");
   customBefore=new HashMap<>();for(String k:props.nameSet())customBefore.put(k,props.get(k));
   // Restrict rewriting to the custom property section; preserve all other sections.
   List<Section> sections=d.getSections();List<Map<Long,String>> values=new ArrayList<>();
   for(Section s:sections){Map<Long,String> v=new TreeMap<>();for(Property p:s.getProperties())v.put(p.getID(),p.getType()+":"+String.valueOf(p.getValue()));values.add(v);}
   props.put("PortalFilesCopyId",id);d.setCustomProperties(props);d.write(fs.getRoot(),PROP);
   try(OutputStream o=Files.newOutputStream(output,StandardOpenOption.CREATE_NEW)){fs.writeFilesystem(o);}
   try(POIFSFileSystem check=new POIFSFileSystem(output.toFile(),true)){
    if(!before.equals(manifest(check.getRoot(),"")))throw new IOException("content changed");
    DocumentSummaryInformation ds;try(DocumentInputStream in=check.createDocumentInputStream(PROP)){ds=(DocumentSummaryInformation)PropertySetFactory.create(in);}
    CustomProperties cp=ds.getCustomProperties();if(cp==null||!id.equals(cp.get("PortalFilesCopyId")))throw new IOException("missing copy id");
    for(var entry:customBefore.entrySet())if(!Objects.deepEquals(entry.getValue(),cp.get(entry.getKey())))throw new IOException("custom property changed");
    if(cp.size()!=customBefore.size()+1)throw new IOException("extra custom property");
    if(!values.isEmpty()){Section prior=sections.get(0),after=ds.getSections().get(0);if(!prior.equals(after))throw new IOException("standard properties changed");}
   }
  }
  System.out.println("{\"ok\":true}");
 }
}
