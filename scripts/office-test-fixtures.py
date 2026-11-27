import sys
sys.path.insert(0, '/opt/office-worker')
from convert import props
from pathlib import Path
import uno
root = Path('/exchange/fixtures')
root.mkdir(exist_ok=True)
context = uno.getComponentContext()
resolver = context.ServiceManager.createInstanceWithContext('com.sun.star.bridge.UnoUrlResolver', context)
remote = resolver.resolve('uno:socket,host=127.0.0.1,port=2002;urp;StarOffice.ComponentContext')
desktop = remote.ServiceManager.createInstanceWithContext('com.sun.star.frame.Desktop', remote)
for kind, factory, filter_name in [('doc','swriter','MS Word 97'),('xls','scalc','MS Excel 97'),('ppt','simpress','MS PowerPoint 97')]:
    document = desktop.loadComponentFromURL('private:factory/'+factory, '_blank', 0, props(Hidden=True, MacroExecutionMode=4))
    if kind == 'doc':
        document.Text.String = 'Documento de teste do portal-files\n' + '\n'.join('Linha %d: conteudo de validacao.' % i for i in range(40))
        table = document.createInstance('com.sun.star.text.TextTable')
        table.initialize(2, 2)
        document.Text.insertTextContent(document.Text.End, table, False)
        table.getCellByName('A1').String = 'Tabela preservada'
        table.getCellByName('B2').String = 'Final'
    elif kind == 'xls':
        sheet = document.Sheets.getByIndex(0)
        sheet.getCellRangeByName('A1').String = 'Valor'
        sheet.getCellRangeByName('A2').Value = 42
        sheet.getCellRangeByName('B2').Formula = '=A2*2'
    else:
        slide = document.DrawPages.getByIndex(0)
        shape = document.createInstance('com.sun.star.drawing.TextShape')
        position = uno.createUnoStruct('com.sun.star.awt.Point');position.X=2000;position.Y=2000
        size = uno.createUnoStruct('com.sun.star.awt.Size');size.Width=18000;size.Height=5000
        shape.Position=position;shape.Size=size;slide.add(shape);shape.String='Apresentacao de teste portal-files'
    document.storeAsURL(uno.systemPathToFileUrl(str(root/('source.'+kind))), props(FilterName=filter_name, Overwrite=True))
    document.close(True)
print('Fixtures DOC/XLS/PPT created')
